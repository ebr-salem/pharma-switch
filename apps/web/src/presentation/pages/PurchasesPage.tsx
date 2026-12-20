import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Award,
  BadgePercent,
  Camera,
  Check,
  Eye,
  FileText,
  Gift,
  Phone,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  buildSearchableViewForPharmacyProduct,
  calculatePurchaseLineCost,
  computeSupplierIntelligenceReport,
  hasAnyPermission,
  hasPermission,
  normalizeDrugSearchText,
  roundMoney,
  scoreCatalogItemForQuery,
  type Product,
  type PurchaseInvoice,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import {
  OfflinePharmacyService,
  type PurchaseDraftItem,
} from '../../application/OfflinePharmacyService';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { PurchaseInvoiceDetailsModal } from '../components/InvoiceDetailsModal';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { BidiText } from '../components/BidiText';
import { ActionTooltip, IconActionButton } from '../components/ActionControls';
import { useApp, useSectionJumpTarget } from '../context/AppContext';
import { formatMoney, t } from '../i18n/teamTranslations';

function defaultExpiryOneYearAhead(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const PurchasesPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast, locale } = useApp();
  const newInvoiceRef = useRef<HTMLDivElement | null>(null);
  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const currencyShort = t(locale, 'ج', 'EGP');
  const canCreatePurchase = activeUser ? hasPermission(activeUser, 'PURCHASE_CREATE') : false;
  const canEditPrice = activeUser ? hasPermission(activeUser, 'PURCHASE_EDIT_PRICE') : false;
  const canManageSuppliers = activeUser ? hasPermission(activeUser, 'SUPPLIERS_MANAGE') : false;
  const canSeeCostAnalytics = activeUser
    ? hasAnyPermission(activeUser, ['VIEW_PROFIT_NUMBERS', 'PURCHASE_CREATE'])
    : false;
  const [subTab, setSubTab] = useState<'new' | 'suppliers' | 'history'>(
    canCreatePurchase ? 'new' : 'suppliers'
  );
  useSectionJumpTarget('purchases-new-invoice', newInvoiceRef, () => {
    if (canCreatePurchase) setSubTab('new');
  });

  const suppliers =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.suppliers.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const products =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const purchases =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      const list = await localDb.purchases.where('pharmacyId').equals(activePharmacy.id).toArray();
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }, [activePharmacy?.id]) ?? [];

  const batches =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.batches.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  // Invoice Header State
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [isReturnInvoice, setIsReturnInvoice] = useState(false);
  const [lines, setLines] = useState<(PurchaseDraftItem & { productName: string })[]>([]);
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [drugQuery, setDrugQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // History Filters (Supplier & Medicine Comparison)
  const [historySupplierFilter, setHistorySupplierFilter] = useState<string>('ALL');
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');

  // Add Supplier Modal
  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supRep, setSupRep] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supTerms, setSupTerms] = useState('15');

  // Pay Supplier Modal
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);
  const [paySupplierAmt, setPaySupplierAmt] = useState('');
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseInvoice | null>(null);

  const activeSupplierId = selectedSupplierId || suppliers[0]?.id || '';

  const productSearchViews = useMemo(
    () =>
      products.map((p) => ({
        product: p,
        view: buildSearchableViewForPharmacyProduct(p),
      })),
    [products]
  );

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

  const perfBySupplierId = useMemo(
    () => new Map(supplierIntel.suppliers.map((s) => [s.supplierId, s])),
    [supplierIntel]
  );

  const matchingDrugs = useMemo(() => {
    const q = drugQuery.trim();
    if (!q) return [];
    const qLower = q.toLowerCase();
    return productSearchViews
      .filter(
        ({ product: p, view }) =>
          p.name.toLowerCase().includes(qLower) ||
          p.barcode.includes(q) ||
          p.activeIngredient.toLowerCase().includes(qLower) ||
          scoreCatalogItemForQuery(q, view) !== null
      )
      .map(({ product }) => product)
      .slice(0, 6);
  }, [productSearchViews, drugQuery]);

  const matchedProductIdsForHistory = useMemo(() => {
    const q = historySearchQuery.trim();
    if (!q) return new Set<string>();
    const qLower = q.toLowerCase();
    const ids = new Set<string>();
    for (const { product: p, view } of productSearchViews) {
      if (
        p.name.toLowerCase().includes(qLower) ||
        p.barcode.includes(q) ||
        p.activeIngredient.toLowerCase().includes(qLower) ||
        scoreCatalogItemForQuery(q, view) !== null
      ) {
        ids.add(p.id);
      }
    }
    return ids;
  }, [productSearchViews, historySearchQuery]);

  const filteredPurchases = useMemo(() => {
    const qNorm = normalizeDrugSearchText(historySearchQuery);
    const qLower = historySearchQuery.trim().toLowerCase();
    return purchases.filter((pur) => {
      if (historySupplierFilter !== 'ALL' && pur.supplierId !== historySupplierFilter) {
        return false;
      }
      if (!qLower) return true;
      if (pur.invoiceNumber.toLowerCase().includes(qLower)) return true;
      if (pur.supplierName.toLowerCase().includes(qLower)) return true;
      if (qNorm && normalizeDrugSearchText(pur.supplierName).includes(qNorm)) return true;
      return pur.items.some(
        (item) =>
          matchedProductIdsForHistory.has(item.productId) ||
          item.productName.toLowerCase().includes(qLower) ||
          (qNorm && normalizeDrugSearchText(item.productName).includes(qNorm))
      );
    });
  }, [purchases, historySupplierFilter, historySearchQuery, matchedProductIdsForHistory]);

  const filteredSupplierStats = useMemo(() => {
    let totalCost = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let totalBoxes = 0;
    let totalBonus = 0;
    let totalRetail = 0;
    let count = 0;

    for (const pur of filteredPurchases) {
      const isRet = Boolean(pur.isReturn) || pur.status === 'RETURNED';
      const sign = isRet ? -1 : 1;
      if (!isRet) count += 1;
      totalCost += sign * (pur.subtotalCost || 0);
      totalPaid += sign * (pur.paidAmount || 0);
      totalRemaining += sign * (pur.remainingAmount || 0);
      for (const item of pur.items) {
        const boxes = (item.receivedBoxes || 0) + (item.bonusBoxes || 0);
        totalBoxes += sign * boxes;
        totalBonus += sign * (item.bonusBoxes || 0);
        totalRetail += sign * (boxes * (item.publicPricePerBox || 0));
      }
    }

    const estProfit = roundMoney(Math.max(0, totalRetail - totalCost));
    return {
      invoicesCount: count,
      totalCost: roundMoney(Math.max(0, totalCost)),
      totalPaid: roundMoney(Math.max(0, totalPaid)),
      totalRemaining: roundMoney(Math.max(0, totalRemaining)),
      totalBoxes: Math.max(0, totalBoxes),
      totalBonus: Math.max(0, totalBonus),
      estProfit,
    };
  }, [filteredPurchases]);

  const medicineComparisonsForQuery = useMemo(() => {
    if (!canSeeCostAnalytics) return [];
    if (historySearchQuery.trim().length < 2) return [];
    const list = [];
    for (const pid of matchedProductIdsForHistory) {
      const comp = supplierIntel.productComparisons[pid];
      if (comp && comp.offers.length > 0) {
        list.push(comp);
        if (list.length >= 3) break;
      }
    }
    return list;
  }, [canSeeCostAnalytics, historySearchQuery, matchedProductIdsForHistory, supplierIntel]);

  const addProductToInvoice = (product: Product) => {
    setLines((prev) => {
      if (prev.some((l) => l.productId === product.id)) {
        return prev.map((l) =>
          l.productId === product.id
            ? { ...l, orderedBoxes: l.orderedBoxes + 1, receivedBoxes: l.receivedBoxes + 1 }
            : l
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          batchNumber: `B-${Math.floor(100 + Math.random() * 900)}`,
          expiryDate: defaultExpiryOneYearAhead(),
          orderedBoxes: 5,
          receivedBoxes: 5,
          bonusBoxes: 0,
          publicPricePerBox: product.defaultBoxSalePrice,
          pharmacistDiscountPct: 20,
          extraDiscountPct: 0,
        },
      ];
    });
    setDrugQuery('');
  };

  const invoiceSubtotal = useMemo(() => {
    return roundMoney(
      lines.reduce((sum, l) => {
        const calc = calculatePurchaseLineCost({
          receivedBoxes: l.receivedBoxes,
          bonusBoxes: l.bonusBoxes,
          publicPricePerBox: l.publicPricePerBox,
          pharmacistDiscountPct: l.pharmacistDiscountPct,
          extraDiscountPct: l.extraDiscountPct,
        });
        return sum + calc.lineTotalCost;
      }, 0)
    );
  }, [lines]);

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser) return;
    if (!activeSupplierId) {
      showToast('اختر المورد أولاً أو أضف مورداً جديداً.', 'error');
      return;
    }
    try {
      const paid = paidAmount === '' ? invoiceSubtotal : Number(paidAmount);
      const saved = await OfflinePharmacyService.receivePurchaseInvoice({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        supplierId: activeSupplierId,
        invoiceNumber,
        items: lines,
        paidAmount: paid,
        isReturn: isReturnInvoice,
      });
      setLines([]);
      setInvoiceNumber('');
      setPaidAmount('');
      showToast(
        `تم اعتماد الفاتورة ${saved.invoiceNumber} وتحديث المخزون وصافي التكلفة فوراً!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الفاتورة', 'error');
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser) return;
    try {
      const created = await OfflinePharmacyService.upsertSupplier({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        supplier: {
          name: supName,
          representativeName: supRep,
          phone: supPhone,
          whatsapp: supPhone.startsWith('0') ? `2${supPhone}` : supPhone,
          paymentTermsDays: Number(supTerms || 0),
          balanceDue: 0,
        },
      });
      setSelectedSupplierId(created.id);
      setShowAddSupplier(false);
      setSupName('');
      setSupRep('');
      setSupPhone('');
      showToast(`تمت إضافة المورد "${created.name}"`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة المورد', 'error');
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !payingSupplierId) return;
    try {
      await OfflinePharmacyService.paySupplier({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        supplierId: payingSupplierId,
        amount: Number(paySupplierAmt || 0),
      });
      setPayingSupplierId(null);
      setPaySupplierAmt('');
      showToast('تم تسجيل الدفعة وتحديث مديونية المورد', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل السداد', 'error');
    }
  };

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-4">
      {/* Sub-navigation Dosage-Band Tab Bar */}
      <div className="ps-card overflow-hidden">
        <div
          role="tablist"
          aria-label={t(locale, 'أقسام المشتريات والموردين', 'Purchases & suppliers sections')}
          className="grid grid-cols-3 bg-ps-recessed text-[11px] sm:text-sm font-extrabold"
        >
          {(
            [
              { id: 'new', ar: '+ فاتورة شراء', en: '+ New Invoice' },
              { id: 'suppliers', ar: `الموردون (${suppliers.length})`, en: `Suppliers (${suppliers.length})` },
              { id: 'history', ar: `الفواتير (${purchases.length})`, en: `History (${purchases.length})` },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.id)}
                className={`relative min-h-[46px] px-2 sm:px-4 py-2 transition-colors truncate ps-num ${
                  active
                    ? 'bg-white text-brand-900 font-black shadow-sm'
                    : 'text-ps-muted hover:text-ps-navy hover:bg-slate-100/80'
                }`}
              >
                <span>{locale === 'en' ? tab.en : tab.ar}</span>
                {active && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[3px] bg-brand-600"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'new' && (
        <form onSubmit={handleSavePurchase} className="space-y-4">
          {/* Header Carton Card */}
          <div
            ref={newInvoiceRef}
            data-testid="purchases-new-invoice"
            className="ps-card overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5">
                <Truck className="w-4 h-4 text-brand-400 shrink-0" />
                <h2 className="font-extrabold text-sm">
                  {t(locale, 'تسجيل فاتورة مخزن / مورد', 'Supplier Purchase Invoice')}
                </h2>
              </div>

              <label
                className={`inline-flex items-center gap-2 text-xs font-extrabold px-3 py-1.5 rounded-md border cursor-pointer transition-colors ${
                  isReturnInvoice
                    ? 'bg-red-600 text-white border-red-500'
                    : 'bg-slate-800 text-slate-100 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isReturnInvoice}
                  onChange={(e) => setIsReturnInvoice(e.target.checked)}
                  className="w-3.5 h-3.5 accent-red-500"
                />
                <span>{t(locale, 'مرتجع لمورد', 'Supplier Return')}</span>
              </label>
            </div>
            <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

            <div className="p-4 sm:p-5 space-y-4">
              <p className="text-xs text-ps-muted font-semibold">
                {t(
                  locale,
                  'يحسب صافي تكلفة العلبة الحقيقي تلقائياً بعد الخصم والبونص المجاني.',
                  'Calculates true net cost per box automatically after pharmacist discount & free bonus boxes.'
                )}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label
                    htmlFor="purchase-supplier"
                    className="block text-xs font-extrabold text-ps-navy mb-1"
                  >
                    {t(locale, 'المخزن / المورد', 'Supplier / Distributor')}
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="purchase-supplier"
                      value={activeSupplierId}
                      onChange={(e) => setSelectedSupplierId(e.target.value)}
                      className="ps-select flex-1 min-w-0 ps-num"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({t(locale, 'مديونية:', 'Due:')} {s.balanceDue} {currencyShort})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowAddSupplier(true)}
                      className="ps-btn-secondary px-3 text-xs shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t(locale, 'مورد', 'Add')}</span>
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-5">
                  <label
                    htmlFor="purchase-inv-num"
                    className="block text-xs font-extrabold text-ps-navy mb-1"
                  >
                    {t(locale, 'رقم فاتورة المورد (اختياري)', 'Supplier Invoice # (optional)')}
                  </label>
                  <input
                    id="purchase-inv-num"
                    type="text"
                    dir="ltr"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="INV-90452"
                    className="ps-input ps-code text-start"
                  />
                </div>
              </div>

              {/* Fast Add Drug to Purchase Invoice */}
              <div className="relative pt-1">
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-ps-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={drugQuery}
                      onChange={(e) => setDrugQuery(e.target.value)}
                      placeholder={t(
                        locale,
                        'ابحث لإضافة صنف للفاتورة أو امسح الباركود...',
                        'Search medicine to add or scan barcode...'
                      )}
                      className="ps-input ps-10 pe-9 bg-white"
                    />
                    {drugQuery && (
                      <button
                        type="button"
                        onClick={() => setDrugQuery('')}
                        aria-label={t(locale, 'مسح البحث', 'Clear search')}
                        className="absolute end-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-ps-navy"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="ps-btn-primary px-3.5 sm:px-4 shrink-0"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">{t(locale, 'باركود', 'Scan')}</span>
                  </button>
                </div>

                {matchingDrugs.length > 0 && (
                  <div className="absolute z-20 inset-x-0 mt-1.5 bg-white rounded-lg border border-ps-strong shadow-ps-elevated divide-y divide-ps-border overflow-hidden">
                    {matchingDrugs.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addProductToInvoice(p)}
                        className="w-full px-4 py-3 text-start hover:bg-brand-50 flex items-center justify-between gap-2 text-sm font-extrabold transition-colors"
                      >
                        <span className="text-ps-navy truncate">{p.name}</span>
                        <span className="text-xs text-brand-800 shrink-0 ps-num">
                          {t(locale, 'جمهور:', 'Public:')} {p.defaultBoxSalePrice} {currencyLabel} • +{' '}
                          {t(locale, 'إضافة', 'Add')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Purchase Items List with Live Bonus Net Cost Calculation */}
          {lines.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-ps-strong p-7 sm:p-8 text-center space-y-3">
              <p className="text-sm font-extrabold text-ps-navy">
                {t(
                  locale,
                  'اختر الأصناف من شريط البحث بالأعلى أو اضغط على صنف سريع لإضافته للفاتورة:',
                  'Search items above or tap a quick-pick medicine to add to this invoice:'
                )}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {products.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToInvoice(p)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-900 border border-brand-200 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {lines.map((line, idx) => {
                const calc = calculatePurchaseLineCost({
                  receivedBoxes: line.receivedBoxes,
                  bonusBoxes: line.bonusBoxes,
                  publicPricePerBox: line.publicPricePerBox,
                  pharmacistDiscountPct: line.pharmacistDiscountPct,
                  extraDiscountPct: line.extraDiscountPct,
                });

                const updateLine = (patch: Partial<typeof line>) => {
                  setLines((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                  );
                };

                return (
                  <div key={line.productId} className="ps-card overflow-hidden">
                    <div className="px-4 py-2.5 bg-ps-recessed border-b border-ps-border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="ps-stamp bg-ps-dark text-white border-ps-dark font-bold shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-extrabold text-sm sm:text-base text-ps-navy truncate">
                          {line.productName}
                        </span>
                      </div>
                      <IconActionButton
                        variant="danger"
                        label={t(locale, 'حذف الصنف من الفاتورة', 'Remove item')}
                        icon={<Trash2 className="w-4 h-4" />}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    </div>

                    <div className="p-4 space-y-3.5">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                        <div>
                          <label className="block font-extrabold text-ps-muted mb-1">
                            {t(locale, 'الكمية المستلمة', 'Received Boxes')}
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={line.receivedBoxes}
                            onChange={(e) => {
                              const v = Math.max(0, Number(e.target.value || 0));
                              updateLine({
                                receivedBoxes: v,
                                orderedBoxes: Math.max(v, line.orderedBoxes),
                              });
                            }}
                            className="ps-input px-2.5 py-2 min-h-[40px] font-black text-sm text-center ps-num"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-emerald-800 mb-1 flex items-center gap-1">
                            <Gift className="w-3.5 h-3.5 shrink-0" />
                            <span>{t(locale, 'بونص مجاني', 'Bonus Free')}</span>
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={line.bonusBoxes}
                            onChange={(e) =>
                              updateLine({ bonusBoxes: Math.max(0, Number(e.target.value || 0)) })
                            }
                            className="w-full min-h-[40px] px-2.5 py-2 rounded-lg border border-emerald-400 bg-emerald-50/70 focus:bg-white focus:border-emerald-600 focus:outline-none font-black text-sm text-center text-emerald-950 ps-num"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-ps-muted mb-1">
                            {t(locale, `سعر الجمهور (${currencyShort})`, `Public Price (${currencyShort})`)}
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            step="0.25"
                            disabled={!canEditPrice}
                            value={line.publicPricePerBox}
                            onChange={(e) =>
                              updateLine({
                                publicPricePerBox: Math.max(0, Number(e.target.value || 0)),
                              })
                            }
                            className="ps-input px-2.5 py-2 min-h-[40px] font-black text-sm text-center ps-num disabled:opacity-60"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-ps-muted mb-1">
                            {t(locale, 'خصم الصيدلي %', 'Discount %')}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={99}
                            step="0.5"
                            disabled={!canEditPrice}
                            value={line.pharmacistDiscountPct}
                            onChange={(e) =>
                              updateLine({
                                pharmacistDiscountPct: Math.max(0, Number(e.target.value || 0)),
                              })
                            }
                            className="ps-input px-2.5 py-2 min-h-[40px] font-black text-sm text-center ps-num disabled:opacity-60"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-ps-muted mb-1">
                            {t(locale, 'تاريخ الصلاحية', 'Expiry Date')}
                          </label>
                          <input
                            type="date"
                            required
                            dir="ltr"
                            value={line.expiryDate}
                            onChange={(e) => updateLine({ expiryDate: e.target.value })}
                            className="ps-input px-2 py-2 min-h-[40px] font-bold text-xs text-center ps-num"
                          />
                        </div>

                        <div>
                          <label className="block font-extrabold text-ps-muted mb-1">
                            {t(locale, 'رقم التشغيلة', 'Batch / LOT')}
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={line.batchNumber}
                            onChange={(e) => updateLine({ batchNumber: e.target.value })}
                            className="ps-input px-2.5 py-2 min-h-[40px] ps-code font-bold text-xs text-center"
                          />
                        </div>
                      </div>

                      {/* Live Net Cost & Real Profit Carton Flap Strip */}
                      <div className="bg-brand-50 border border-brand-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ps-num">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="text-slate-700 font-semibold">
                            {t(locale, 'يدخل المخزن:', 'Stock in:')}{' '}
                            <strong className="text-ps-navy font-extrabold">
                              {calc.totalBoxesEnteredStock} {t(locale, 'علب', 'boxes')}
                            </strong>
                          </span>
                          <span className="text-slate-700 font-semibold">
                            {t(locale, 'صافي تكلفة العلبة:', 'Net cost/box:')}{' '}
                            <strong className="text-brand-800 text-sm font-black">
                              {calc.netCostPerBox} {currencyLabel}
                            </strong>
                          </span>
                        </div>
                        <div className="font-extrabold text-emerald-900">
                          {t(locale, 'ربح العلبة:', 'Profit/box:')} {calc.expectedProfitPerBox}{' '}
                          {currencyShort} (<bdi dir="ltr">{calc.realProfitMarginPct}%</bdi>) •{' '}
                          {t(locale, 'الإجمالي:', 'Line:')}{' '}
                          <span className="text-ps-navy text-sm font-black">
                            {calc.lineTotalCost} {currencyLabel}
                          </span>
                        </div>
                      </div>

                      {/* Live Historical Best-Price Comparison Strip */}
                      {canSeeCostAnalytics &&
                        (() => {
                          const best =
                            supplierIntel.productComparisons[line.productId]?.cheapestOffer;
                          if (!best || best.bestNetCostPerBox <= 0) return null;
                          const diff = roundMoney(calc.netCostPerBox - best.bestNetCostPerBox);
                          const isWorse = diff > 0.05;
                          const isBetter = diff < -0.05;
                          return (
                            <div
                              className={`rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold ps-num border ${
                                isWorse
                                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                                  : isBetter
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                                    : 'bg-ps-recessed border-ps-border text-ps-navy'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <BadgePercent
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isWorse
                                      ? 'text-amber-700'
                                      : isBetter
                                        ? 'text-emerald-700'
                                        : 'text-brand-700'
                                  }`}
                                />
                                <span>
                                  {t(locale, 'أفضل صافي سابق:', 'Best prior net:')}{' '}
                                  <strong>
                                    {formatMoney(best.bestNetCostPerBox, locale)} {currencyShort}
                                  </strong>{' '}
                                  {t(locale, 'من', 'from')}{' '}
                                  <strong>«{best.supplierName}»</strong> —{' '}
                                  {t(locale, 'ربح', 'profit')}{' '}
                                  {formatMoney(best.profitPerBox, locale)} {currencyShort}/
                                  {t(locale, 'علبة', 'box')}
                                </span>
                              </span>
                              {isWorse && (
                                <span className="text-amber-900 font-black">
                                  {t(
                                    locale,
                                    `أغلى بـ ${formatMoney(diff, locale)} ج/علبة`,
                                    `${formatMoney(diff, locale)} EGP higher/box`
                                  )}
                                </span>
                              )}
                              {isBetter && (
                                <span className="text-emerald-800 font-black">
                                  {t(
                                    locale,
                                    `أوفر بـ ${formatMoney(Math.abs(diff), locale)} ج/علبة!`,
                                    `Saves ${formatMoney(Math.abs(diff), locale)} EGP/box!`
                                  )}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  </div>
                );
              })}

              {/* Invoice Total & Settlement Footer */}
              <div className="bg-ps-dark text-white rounded-xl overflow-hidden shadow-ps-elevated border border-slate-800">
                <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />
                <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                  <div className="sm:col-span-3 ps-num">
                    <div className="text-xs text-slate-300 font-bold">
                      {t(locale, 'إجمالي فاتورة المورد', 'Supplier Invoice Total')}
                    </div>
                    <div className="text-2xl font-black text-brand-400 mt-0.5">
                      {invoiceSubtotal}{' '}
                      <span className="text-sm font-extrabold">{currencyLabel}</span>
                    </div>
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="purchase-paid-amount"
                      className="block text-xs font-bold text-slate-300 mb-1.5"
                    >
                      {t(
                        locale,
                        'المبلغ المسدد الآن (فارغ = نقدي بالكامل، أو 0 للآجل)',
                        'Paid now (empty = full cash, 0 = credit)'
                      )}
                    </label>
                    <input
                      id="purchase-paid-amount"
                      type="number"
                      min={0}
                      max={invoiceSubtotal}
                      step="0.5"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      placeholder={t(
                        locale,
                        `نقدي بالكامل (${invoiceSubtotal} ج)`,
                        `Full cash (${invoiceSubtotal} EGP)`
                      )}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white placeholder:text-slate-400 font-bold text-sm focus:outline-none focus:border-brand-400 ps-num"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <button
                      type="submit"
                      disabled={!canCreatePurchase}
                      className="w-full min-h-[46px] py-3 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      <Check className="w-5 h-5 shrink-0" />
                      <span>{t(locale, 'اعتماد الفاتورة وتغذية المخزن', 'Save & Update Stock')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Suppliers & Direct Rep Call / WhatsApp Tab */}
      {subTab === 'suppliers' && (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="font-extrabold text-base text-ps-navy">
                {t(locale, 'قائمة الموردين والمديونيات', 'Suppliers & Balances')}
              </h2>
              <p className="text-xs text-ps-muted font-medium">
                {t(
                  locale,
                  'تواصل مع المندوب مباشرة أو سجّل دفعات السداد',
                  'Contact distributor reps or record debt payments'
                )}
              </p>
            </div>
            {canManageSuppliers && (
              <button
                type="button"
                onClick={() => setShowAddSupplier(true)}
                className="ps-btn-primary text-xs sm:text-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{t(locale, 'إضافة مورد / مخزن', 'Add Supplier')}</span>
              </button>
            )}
          </div>

          {/* Supplier Performance & Price Intelligence Summary Panel */}
          {canSeeCostAnalytics && supplierIntel.grandTotalNetSpend > 0 && (
            <div className="ps-card overflow-hidden">
              <div className="px-4 py-2.5 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <TrendingUp className="w-4 h-4 text-brand-400 shrink-0" />
                  <h3 className="font-extrabold text-sm">
                    {t(
                      locale,
                      'إحصائيات ومقارنة أداء الموردين',
                      'Supplier Performance & Price Intelligence'
                    )}
                  </h3>
                </div>
                <span className="ps-stamp-dark ps-num">
                  {supplierIntel.suppliers.filter((s) => s.totalBoxesSupplied > 0).length}{' '}
                  {t(locale, 'موردين نشطين', 'active')}
                </span>
              </div>
              <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-ps-border bg-white">
                {/* 1. Top Supplier by Volume */}
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-ps-muted">
                    <Truck className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                    <span>{t(locale, 'أعلى مورد توريداً', 'Top Supplier (Volume)')}</span>
                  </div>
                  <div className="font-extrabold text-sm text-ps-navy truncate">
                    {supplierIntel.topSupplierByVolume?.supplierName || '—'}
                  </div>
                  {supplierIntel.topSupplierByVolume && (
                    <div className="text-xs font-bold text-brand-800 ps-num">
                      {formatMoney(supplierIntel.topSupplierByVolume.totalNetSpend, locale)}{' '}
                      {currencyLabel} (
                      <bdi dir="ltr">{supplierIntel.topSupplierByVolume.spendSharePct}%</bdi>)
                    </div>
                  )}
                  {supplierIntel.topSupplierByVolume && (
                    <div className="text-[11px] text-ps-muted font-semibold ps-num">
                      {formatMoney(supplierIntel.topSupplierByVolume.totalBoxesSupplied, locale)}{' '}
                      {t(locale, 'علبة', 'boxes')} •{' '}
                      {supplierIntel.topSupplierByVolume.distinctProductsCount}{' '}
                      {t(locale, 'أصناف', 'items')}
                    </div>
                  )}
                </div>

                {/* 2. Cheapest / Most Cost-Effective Supplier */}
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-ps-muted">
                    <BadgePercent className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{t(locale, 'أرخص / أوفر مورد فعلياً', 'Best Net Cost / Savings')}</span>
                  </div>
                  <div className="font-extrabold text-sm text-ps-navy truncate">
                    {supplierIntel.cheapestSupplier?.supplierName || '—'}
                  </div>
                  {supplierIntel.cheapestSupplier && (
                    <div className="text-xs font-black text-emerald-800 ps-num">
                      {t(locale, 'متوسط خصم فعلي:', 'Eff. savings:')}{' '}
                      <bdi dir="ltr">
                        {supplierIntel.cheapestSupplier.weightedEffectiveSavingsPct}%
                      </bdi>
                    </div>
                  )}
                  {supplierIntel.cheapestSupplier && (
                    <div className="text-[11px] text-ps-muted font-semibold ps-num">
                      {supplierIntel.cheapestSupplier.cheapestProductWinsCount > 0
                        ? t(
                            locale,
                            `الأرخص في ${supplierIntel.cheapestSupplier.cheapestProductWinsCount} صنف مشترك`,
                            `Lowest on ${supplierIntel.cheapestSupplier.cheapestProductWinsCount} shared item(s)`
                          )
                        : t(
                            locale,
                            'شامل الخصم والبونص عن سعر الجمهور',
                            'Includes discount & bonus off public price'
                          )}
                    </div>
                  )}
                </div>

                {/* 3. Top Free Bonus Supplier */}
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-ps-muted">
                    <Gift className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>{t(locale, 'أكثر مورد في البونص', 'Top Free Bonus')}</span>
                  </div>
                  <div className="font-extrabold text-sm text-ps-navy truncate">
                    {supplierIntel.topBonusSupplier?.supplierName || '—'}
                  </div>
                  <div className="text-xs font-bold text-emerald-800 ps-num">
                    {supplierIntel.topBonusSupplier
                      ? t(
                          locale,
                          `${formatMoney(supplierIntel.topBonusSupplier.totalBonusBoxes, locale)} علبة بونص مجاني`,
                          `${formatMoney(supplierIntel.topBonusSupplier.totalBonusBoxes, locale)} free bonus boxes`
                        )
                      : t(locale, 'لا يوجد بونص مسجل بعد', 'No bonus boxes yet')}
                  </div>
                  <div className="text-[11px] text-ps-muted font-semibold ps-num">
                    {t(locale, 'إجمالي البونص الكلي:', 'Total bonus:')}{' '}
                    {formatMoney(supplierIntel.grandTotalBonusBoxes, locale)}{' '}
                    {t(locale, 'علبة', 'boxes')}
                  </div>
                </div>

                {/* 4. Expected Gross Profit from Supplies */}
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-ps-muted">
                    <Award className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                    <span>{t(locale, 'الربح المتوقع من التوريدات', 'Est. Supply Profit')}</span>
                  </div>
                  <div className="font-black text-sm text-ps-navy ps-num">
                    {formatMoney(supplierIntel.grandEstimatedGrossProfit, locale)}{' '}
                    <span className="text-xs font-bold">{currencyLabel}</span>
                  </div>
                  {supplierIntel.topProfitSupplier && (
                    <div className="text-xs font-bold text-brand-800 truncate">
                      {t(locale, 'الأعلى ربحية:', 'Top profit:')}{' '}
                      {supplierIntel.topProfitSupplier.supplierName}
                    </div>
                  )}
                  <div className="text-[11px] text-ps-muted font-semibold ps-num">
                    {t(locale, 'إجمالي المشتريات:', 'Total spend:')}{' '}
                    {formatMoney(supplierIntel.grandTotalNetSpend, locale)} {currencyShort}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {suppliers.map((sup) => {
              const perf = perfBySupplierId.get(sup.id);
              const isCheapest =
                canSeeCostAnalytics &&
                supplierIntel.cheapestSupplier?.supplierId === sup.id &&
                (perf?.totalBoxesSupplied ?? 0) > 0;
              const isTopVolume =
                canSeeCostAnalytics &&
                supplierIntel.topSupplierByVolume?.supplierId === sup.id &&
                (perf?.totalNetSpend ?? 0) > 0;

              return (
                <div key={sup.id} className="ps-card overflow-hidden flex flex-col justify-between">
                  <div className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="font-extrabold text-base text-ps-navy truncate">
                          {sup.name}
                        </h3>
                        {isCheapest && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold whitespace-nowrap">
                            {t(locale, 'الأوفر سعراً', 'Lowest Net Cost')}
                          </span>
                        )}
                        {isTopVolume && (
                          <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 text-[10px] font-extrabold whitespace-nowrap">
                            {t(locale, 'الأعلى توريداً', 'Top Volume')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ps-muted font-semibold">
                        {t(locale, 'المندوب:', 'Rep:')}{' '}
                        {sup.representativeName || t(locale, 'غير محدد', 'Not set')} •{' '}
                        {t(locale, 'السداد:', 'Terms:')}{' '}
                        {sup.paymentTermsDays === 0
                          ? t(locale, 'نقدي', 'Cash')
                          : `${sup.paymentTermsDays} ${t(locale, 'يوم', 'days')}`}
                      </p>
                    </div>

                    <div className="text-end shrink-0 ps-num">
                      <div className="text-[11px] text-ps-muted font-bold">
                        {t(locale, 'المديونية المستحقة', 'Balance Due')}
                      </div>
                      <div
                        className={`text-xl font-black leading-tight ${
                          sup.balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatMoney(sup.balanceDue, locale)}{' '}
                        <span className="text-xs font-bold">{currencyLabel}</span>
                      </div>
                    </div>
                  </div>

                  {/* Per-Supplier Supply & Discount Metrics Strip */}
                  {canSeeCostAnalytics && perf && (perf.totalBoxesSupplied > 0 || perf.invoicesCount > 0) && (
                    <div className="px-4 py-2.5 border-t border-ps-border bg-white grid grid-cols-3 gap-2 text-xs ps-num">
                      <div className="min-w-0">
                        <div className="text-[10px] text-ps-muted font-bold">
                          {t(locale, 'المسحوبات', 'Purchases')}
                        </div>
                        <div className="font-extrabold text-ps-navy truncate">
                          {formatMoney(perf.totalNetSpend, locale)} {currencyShort}
                        </div>
                        <div className="text-[10px] text-ps-muted font-semibold">
                          {perf.distinctProductsCount} {t(locale, 'أصناف', 'items')}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-ps-muted font-bold">
                          {t(locale, 'الخصم الفعلي', 'Eff. Discount')}
                        </div>
                        <div className="font-black text-emerald-800">
                          <bdi dir="ltr">{perf.weightedEffectiveSavingsPct}%</bdi>
                        </div>
                        <div className="text-[10px] text-ps-muted font-semibold">
                          {perf.totalBonusBoxes > 0
                            ? `${formatMoney(perf.totalBonusBoxes, locale)} ${t(locale, 'بونص', 'bonus')}`
                            : `${perf.invoicesCount} ${t(locale, 'فواتير', 'inv')}`}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] text-ps-muted font-bold">
                          {t(locale, 'ربح البضاعة', 'Est. Profit')}
                        </div>
                        <div className="font-extrabold text-brand-800 truncate">
                          {formatMoney(perf.estimatedGrossProfit, locale)} {currencyShort}
                        </div>
                        <div className="text-[10px] text-ps-muted font-semibold">
                          {formatMoney(perf.totalBoxesSupplied, locale)} {t(locale, 'علبة', 'boxes')}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-ps-recessed border-t border-ps-border">
                    <button
                      type="button"
                      onClick={() => {
                        setHistorySupplierFilter(sup.id);
                        setSubTab('history');
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-brand-50 hover:border-brand-300 border border-ps-strong text-ps-navy text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                      <span>{t(locale, 'مسحوبات المورد', 'Supplies')}</span>
                    </button>
                    {sup.phone && (
                      <ActionTooltip label={t(locale, `اتصال بـ ${sup.phone}`, `Call ${sup.phone}`)}>
                        <a
                          href={`tel:${sup.phone}`}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-ps-strong text-ps-navy text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                          <span>{t(locale, 'اتصال', 'Call')}</span>
                        </a>
                      </ActionTooltip>
                    )}
                    {sup.whatsapp && (
                      <ActionTooltip label={t(locale, 'إرسال قائمة النواقص على واتساب', 'Send shortages via WhatsApp')}>
                        <a
                          href={`https://wa.me/${sup.whatsapp.replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                        >
                          <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{t(locale, 'واتساب نواقص', 'WhatsApp')}</span>
                        </a>
                      </ActionTooltip>
                    )}
                    {canManageSuppliers && sup.balanceDue > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayingSupplierId(sup.id);
                          setPaySupplierAmt(String(sup.balanceDue));
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold flex items-center gap-1.5 ms-auto transition-colors"
                      >
                        <Wallet className="w-3.5 h-3.5 shrink-0" />
                        <span>{t(locale, 'تسجيل سداد', 'Pay')}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Purchase Invoices History Tab */}
      {subTab === 'history' && (
        <div className="space-y-3.5">
          {/* Supplier & Medicine Comparison Filter Bar */}
          <div className="ps-card overflow-hidden">
            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5">
                <select
                  aria-label={t(locale, 'تصفية حسب المورد', 'Filter by supplier')}
                  value={historySupplierFilter}
                  onChange={(e) => setHistorySupplierFilter(e.target.value)}
                  className="ps-select bg-ps-recessed text-xs sm:text-sm"
                >
                  <option value="ALL">
                    {t(locale, 'كل الموردين', 'All Suppliers')} ({purchases.length})
                  </option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-7 relative">
                <Search className="w-4 h-4 text-ps-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearchQuery}
                  onChange={(e) => setHistorySearchQuery(e.target.value)}
                  placeholder={t(
                    locale,
                    'ابحث باسم الدواء (لمقارنة أسعاره بين الموردين) أو رقم الفاتورة...',
                    'Search medicine name (to compare supplier prices) or invoice #...'
                  )}
                  className="ps-input ps-10 pe-9 bg-ps-recessed text-xs sm:text-sm"
                />
                {historySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setHistorySearchQuery('')}
                    aria-label={t(locale, 'مسح البحث', 'Clear search')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-ps-navy"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {historySupplierFilter !== 'ALL' && (
              <div className="px-4 py-2.5 bg-ps-recessed border-t border-ps-border flex flex-wrap items-center justify-between gap-2 text-xs font-bold ps-num">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="text-ps-navy font-extrabold">
                    {suppliers.find((s) => s.id === historySupplierFilter)?.name}
                  </span>
                  <span className="text-ps-muted">
                    {filteredSupplierStats.invoicesCount} {t(locale, 'فواتير', 'inv')} •{' '}
                    {formatMoney(filteredSupplierStats.totalBoxes, locale)}{' '}
                    {t(locale, 'علبة', 'boxes')}
                    {filteredSupplierStats.totalBonus > 0
                      ? ` (${formatMoney(filteredSupplierStats.totalBonus, locale)} ${t(locale, 'بونص', 'bonus')})`
                      : ''}
                  </span>
                  {canSeeCostAnalytics && (
                    <>
                      <span className="text-brand-800">
                        {t(locale, 'الصافي:', 'Net:')} {formatMoney(filteredSupplierStats.totalCost, locale)}{' '}
                        {currencyShort}
                      </span>
                      <span className="text-emerald-800">
                        {t(locale, 'ربح متوقع:', 'Est. profit:')}{' '}
                        {formatMoney(filteredSupplierStats.estProfit, locale)} {currencyShort}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setHistorySupplierFilter('ALL')}
                  className="text-brand-800 hover:underline font-extrabold"
                >
                  {t(locale, 'عرض الكل', 'Show all')}
                </button>
              </div>
            )}
          </div>

          {/* Head-to-Head Medicine Price Comparison Across Suppliers */}
          {medicineComparisonsForQuery.length > 0 && (
            <div className="space-y-3">
              {medicineComparisonsForQuery.map((comp) => (
                <div key={comp.productId} className="ps-card overflow-hidden">
                  <div className="px-4 py-2.5 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <BadgePercent className="w-4 h-4 text-brand-400 shrink-0" />
                      <h3 className="font-extrabold text-sm truncate">
                        {t(locale, 'مقارنة أسعار الموردين:', 'Supplier Price Comparison:')}{' '}
                        <BidiText text={comp.productName} />
                      </h3>
                    </div>
                    {comp.maxSavingsPerBox > 0 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-extrabold ps-num whitespace-nowrap">
                        {t(
                          locale,
                          `يوفر حتى ${formatMoney(comp.maxSavingsPerBox, locale)} ج/علبة`,
                          `Saves up to ${formatMoney(comp.maxSavingsPerBox, locale)} EGP/box`
                        )}
                      </span>
                    )}
                  </div>
                  <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />
                  <div className="divide-y divide-ps-border bg-white">
                    {comp.offers.map((offer) => (
                      <div
                        key={`${offer.productId}-${offer.supplierId}`}
                        className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ps-num ${
                          offer.isCheapestForProduct ? 'bg-emerald-50/50' : 'bg-white'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-ps-navy">
                              {offer.supplierName}
                            </span>
                            {offer.isCheapestForProduct && comp.offers.length >= 2 && (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-950 border border-emerald-300 text-[10px] font-black">
                                {t(locale, 'الأرخص صافي تكلفة', 'Lowest Net Cost')}
                              </span>
                            )}
                            {offer.lastInvoiceNumber && (
                              <span className="ps-stamp bg-ps-recessed">
                                {offer.lastInvoiceNumber}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-ps-muted font-semibold flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>
                              {t(locale, 'جمهور:', 'Public:')}{' '}
                              {formatMoney(offer.latestPublicPricePerBox, locale)} {currencyShort}
                            </span>
                            {offer.lastPharmacistDiscountPct !== null && (
                              <span>
                                {t(locale, 'خصم:', 'Disc:')}{' '}
                                <bdi dir="ltr">{offer.lastPharmacistDiscountPct}%</bdi>
                              </span>
                            )}
                            <span>
                              {formatMoney(offer.totalBoxesSupplied, locale)}{' '}
                              {t(locale, 'علبة', 'boxes')}
                              {offer.totalBonusBoxes > 0
                                ? ` (${formatMoney(offer.totalBonusBoxes, locale)} ${t(locale, 'بونص', 'bonus')})`
                                : ''}
                            </span>
                            {offer.lastSuppliedAt && (
                              <span>
                                {new Date(offer.lastSuppliedAt).toLocaleDateString(
                                  locale === 'en' ? 'en-EG' : 'ar-EG'
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                          <div className="text-start sm:text-end">
                            <div className="text-[10px] text-ps-muted font-bold">
                              {t(locale, 'صافي التكلفة', 'Best Net Cost')}
                            </div>
                            <div className="text-sm font-black text-brand-800">
                              {formatMoney(offer.bestNetCostPerBox, locale)} {currencyLabel}
                            </div>
                          </div>
                          <div className="text-start sm:text-end">
                            <div className="text-[10px] text-ps-muted font-bold">
                              {t(locale, 'ربح العلبة', 'Profit/box')}
                            </div>
                            <div className="text-sm font-black text-emerald-800">
                              {formatMoney(offer.profitPerBox, locale)} {currencyShort}{' '}
                              <span className="text-[11px] font-bold">
                                (<bdi dir="ltr">{offer.effectiveMarginPct}%</bdi>)
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredPurchases.length === 0 ? (
            <div className="ps-card p-10 text-center space-y-2">
              <FileText className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-extrabold text-ps-navy">
                {purchases.length === 0
                  ? t(locale, 'لا توجد فواتير مشتريات مسجلة بعد', 'No purchase invoices yet')
                  : t(locale, 'لا توجد فواتير مطابقة للفلتر الحالي', 'No invoices match this filter')}
              </div>
              <p className="text-xs text-ps-muted">
                {purchases.length === 0
                  ? t(
                      locale,
                      'ابدأ بتسجيل أول فاتورة شراء لتغذية المخزن وحساب صافي التكلفة.',
                      'Record your first supplier invoice to restock and track true net cost.'
                    )
                  : t(
                      locale,
                      'جرّب اختيار «كل الموردين» أو مسح كلمة البحث بالأعلى.',
                      'Try selecting All Suppliers or clearing the search query above.'
                    )}
              </p>
            </div>
          ) : (
            filteredPurchases.map((pur) => (
              <div key={pur.id} className="ps-card overflow-hidden">
                <div className="px-4 py-3 bg-ps-recessed border-b border-ps-border flex items-start sm:items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedPurchase(pur)}
                      className="ps-stamp bg-white font-bold hover:border-brand-600 hover:text-brand-800 transition-colors cursor-pointer"
                    >
                      {pur.invoiceNumber}
                    </button>
                    <span className="font-extrabold text-sm text-ps-navy">
                      {pur.supplierName}
                    </span>
                    {pur.isReturn && (
                      <span className="px-2 py-0.5 rounded bg-red-100 text-red-900 border border-red-300 text-[10px] font-extrabold">
                        {t(locale, 'مرتجع مورد', 'Return')}
                      </span>
                    )}
                    <span className="text-xs text-ps-muted font-semibold">
                      ({new Date(pur.createdAt).toLocaleDateString(locale === 'en' ? 'en-EG' : 'ar-EG')})
                    </span>
                  </div>
                  <div className="flex items-center gap-3 ps-num">
                    <div className="font-black text-base text-brand-800">
                      {formatMoney(pur.subtotalCost, locale)}{' '}
                      <span className="text-xs font-bold">{currencyLabel}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPurchase(pur)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white hover:bg-brand-50 hover:border-brand-300 border border-ps-strong text-brand-800 text-xs font-extrabold inline-flex items-center gap-1 transition-colors shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>{t(locale, 'تفاصيل الفاتورة', 'Details')}</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {pur.items.map((i) => {
                      const profitPerBox = roundMoney(
                        Math.max(0, (i.publicPricePerBox || 0) - (i.netCostPerBox || 0))
                      );
                      return (
                        <span
                          key={i.id}
                          className="px-2.5 py-1 rounded-md bg-ps-recessed border border-ps-border text-slate-700 font-semibold ps-num"
                        >
                          <strong className="text-ps-navy">
                            <BidiText text={i.productName} />
                          </strong>
                          : {i.receivedBoxes} {t(locale, 'علبة', 'box')}
                          {i.bonusBoxes > 0
                            ? ` + ${i.bonusBoxes} ${t(locale, 'بونص', 'bonus')}`
                            : ''}
                          {canSeeCostAnalytics && (
                            <>
                              {' '}
                              ({t(locale, 'خصم', 'disc')}{' '}
                              <bdi dir="ltr">{i.pharmacistDiscountPct}%</bdi> •{' '}
                              {t(locale, 'صافي', 'net')} {formatMoney(i.netCostPerBox, locale)}{' '}
                              {currencyShort} •{' '}
                              <strong className="text-emerald-800">
                                {t(locale, 'ربح', 'profit')} {formatMoney(profitPerBox, locale)}{' '}
                                {currencyShort}
                              </strong>
                              )
                            </>
                          )}
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-ps-border text-xs font-bold ps-num">
                    <span className="text-emerald-800">
                      {t(locale, 'المدفوع:', 'Paid:')} {formatMoney(pur.paidAmount, locale)}{' '}
                      {currencyLabel}
                    </span>
                    <span className={pur.remainingAmount > 0 ? 'text-amber-700' : 'text-ps-muted'}>
                      {t(locale, 'المتبقي آجل:', 'Remaining credit:')}{' '}
                      {formatMoney(pur.remainingAmount, locale)} {currencyLabel}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Camera Scanner Modal for Purchase Invoice */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title={t(locale, 'مسح باركود الصنف لإضافته لفاتورة الشراء', 'Scan barcode to add item')}
        onDetected={(code) => {
          const match = products.find((p) => p.barcode === code.trim());
          if (match) {
            addProductToInvoice(match);
          } else {
            showToast(
              t(
                locale,
                `الصنف (${code}) غير مسجل بعد — أضفه من تبويب المخزن أولاً.`,
                `Item (${code}) not found — add it from Inventory first.`
              ),
              'info'
            );
          }
        }}
      />

      {/* Add Supplier Modal */}
      {showAddSupplier && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-supplier-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateSupplier}
            className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border"
          >
            <div className="bg-ps-dark text-white px-5 py-3.5 flex items-center justify-between">
              <h3 id="add-supplier-title" className="font-extrabold text-sm">
                {t(locale, 'إضافة مورد / مخزن أدوية', 'Add Supplier / Distributor')}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddSupplier(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

            <div className="p-5 safe-sheet-bottom sm:pb-5 space-y-3.5">
              <div>
                <label className="block text-xs font-extrabold text-ps-navy mb-1">
                  {t(locale, 'اسم المخزن / الشركة', 'Supplier / Company Name')}
                </label>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder={t(locale, 'مثال: مخزن النور للأدوية', 'e.g. Al-Nour Pharma Distributor')}
                  className="ps-input"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-ps-navy mb-1">
                  {t(locale, 'اسم المندوب', 'Representative Name')}
                </label>
                <input
                  type="text"
                  value={supRep}
                  onChange={(e) => setSupRep(e.target.value)}
                  placeholder={t(locale, 'اسم المندوب المسؤول', 'Sales rep name')}
                  className="ps-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-ps-navy mb-1">
                    {t(locale, 'موبايل المندوب / واتساب', 'Rep Phone / WhatsApp')}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="ps-input text-start ps-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-ps-navy mb-1">
                    {t(locale, 'فترة السماح (بالأيام)', 'Payment Terms (days)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={supTerms}
                    onChange={(e) => setSupTerms(e.target.value)}
                    placeholder="15"
                    className="ps-input ps-num"
                  />
                </div>
              </div>

              <button type="submit" className="ps-btn-primary w-full py-3">
                {t(locale, 'حفظ المورد', 'Save Supplier')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pay Supplier Debt Modal */}
      {payingSupplierId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-supplier-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handlePaySupplier}
            className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border"
          >
            <div className="bg-ps-dark text-white px-5 py-3.5 flex items-center justify-between">
              <h3 id="pay-supplier-title" className="font-extrabold text-sm">
                {t(locale, 'تسجيل دفعة سداد للمورد', 'Record Supplier Payment')}
              </h3>
              <button
                type="button"
                onClick={() => setPayingSupplierId(null)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

            <div className="p-5 safe-sheet-bottom sm:pb-5 space-y-3.5">
              <div>
                <label className="block text-xs font-extrabold text-ps-navy mb-1.5">
                  {t(locale, `المبلغ المسدد (${currencyLabel})`, `Amount Paid (${currencyLabel})`)}
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  required
                  value={paySupplierAmt}
                  onChange={(e) => setPaySupplierAmt(e.target.value)}
                  className="ps-input font-black text-lg text-center ps-num"
                />
              </div>

              <button type="submit" className="ps-btn-primary w-full py-3">
                {t(locale, 'تأكيد السداد', 'Confirm Payment')}
              </button>
            </div>
          </form>
        </div>
      )}

      <PurchaseInvoiceDetailsModal
        purchase={selectedPurchase}
        onClose={() => setSelectedPurchase(null)}
      />
    </div>
  );
};
