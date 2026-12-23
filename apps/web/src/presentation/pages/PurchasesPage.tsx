import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  Check,
  Eye,
  FileText,
  Plus,
  Trash2,
  Truck,
  Wallet,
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
import { CopyPhoneChip } from '../components/CopyPhoneChip';
import { PurchaseInvoiceDetailsModal } from '../components/InvoiceDetailsModal';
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

  // History Filters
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

  const effectivePaidNow = paidAmount === '' ? invoiceSubtotal : Math.max(0, Number(paidAmount || 0));
  const remainingCredit = roundMoney(Math.max(0, invoiceSubtotal - effectivePaidNow));

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser) return;
    if (!activeSupplierId) {
      showToast(
        t(locale, 'اختر المورد أولاً أو أضف مورداً جديداً.', 'Select or add a supplier first.'),
        'error'
      );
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
        t(
          locale,
          `تم اعتماد الفاتورة ${saved.invoiceNumber} وتحديث المخزون`,
          `Invoice ${saved.invoiceNumber} saved and stock updated`
        ),
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر حفظ الفاتورة', 'Failed to save invoice'), 'error');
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
      showToast(t(locale, `تمت إضافة المورد "${created.name}"`, `Added supplier "${created.name}"`), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر إضافة المورد', 'Failed to add supplier'), 'error');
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
      showToast(t(locale, 'تم تسجيل الدفعة وتحديث مديونية المورد', 'Payment recorded'), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر تسجيل السداد', 'Payment failed'), 'error');
    }
  };

  return (
    <div className="px-3 py-4 sm:px-5 sm:py-6 max-w-6xl mx-auto space-y-5">
      <SectionHeader
        as="h2"
        size="page"
        title={t(locale, 'المشتريات والموردون', 'Purchases & Suppliers')}
        subtitle={t(
          locale,
          'تسجيل فواتير المخازن وحساب صافي التكلفة بعد البونص ومقارنة أسعار الموردين',
          'Record supplier invoices, compute true net cost with bonus boxes, and compare supplier prices'
        )}
        actions={
          subTab === 'suppliers' && canManageSuppliers ? (
            <Button
              variant="primary"
              size="md"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => setShowAddSupplier(true)}
            >
              {t(locale, 'إضافة مورد', 'Add Supplier')}
            </Button>
          ) : undefined
        }
      />

      {/* Plain Underline Sub-Navigation */}
      <SegmentedTabs<'new' | 'suppliers' | 'history'>
        variant="underline"
        fullWidth
        ariaLabel={t(locale, 'أقسام المشتريات والموردين', 'Purchases sections')}
        value={subTab}
        onChange={setSubTab}
        options={[
          { id: 'new', label: t(locale, 'فاتورة شراء', 'New Invoice') },
          { id: 'suppliers', label: t(locale, 'الموردون', 'Suppliers'), count: suppliers.length },
          { id: 'history', label: t(locale, 'الفواتير', 'History'), count: purchases.length },
        ]}
      />

      {/* TAB 1: NEW PURCHASE INVOICE */}
      {subTab === 'new' && (
        <form onSubmit={handleSavePurchase} className="space-y-5">
          {/* Plain Invoice Header Panel */}
          <div
            ref={newInvoiceRef}
            data-testid="purchases-new-invoice"
            className="bg-surface border border-border rounded-[10px] p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
              <div className="space-y-0.5">
                <h3 className="text-base font-semibold text-ink-primary">
                  {t(locale, 'بيانات الفاتورة', 'Invoice details')}
                </h3>
                <p className="text-xs text-ink-muted">
                  {t(
                    locale,
                    'يُحسب صافي تكلفة العلبة تلقائياً بعد الخصم والبونص المجاني.',
                    'Net cost per box updates automatically after discount & bonus boxes.'
                  )}
                </p>
              </div>
              <Switch
                checked={isReturnInvoice}
                onCheckedChange={setIsReturnInvoice}
                label={t(locale, 'مرتجع لمورد', 'Supplier return')}
                className="shrink-0"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
              <div className="sm:col-span-7 flex items-end gap-2">
                <SelectField
                  id="purchase-supplier"
                  label={t(locale, 'المورد / المخزن', 'Supplier / Distributor')}
                  containerClassName="flex-1 min-w-0"
                  value={activeSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({t(locale, 'مديونية:', 'Due:')} {formatMoney(s.balanceDue, locale)} {currencyShort})
                    </option>
                  ))}
                </SelectField>
                <Button
                  variant="secondary"
                  size="md"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setShowAddSupplier(true)}
                  className="shrink-0"
                >
                  {t(locale, 'مورد', 'Add')}
                </Button>
              </div>

              <TextField
                id="purchase-inv-num"
                label={t(locale, 'رقم الفاتورة (اختياري)', 'Invoice # (optional)')}
                dir="ltr"
                monospace
                containerClassName="sm:col-span-5"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="INV-90452"
              />
            </div>

            {/* Medicine Search Picker */}
            <div className="relative pt-1">
              <div className="flex gap-2">
                <SearchInput
                  value={drugQuery}
                  onValueChange={setDrugQuery}
                  clearLabel={t(locale, 'مسح البحث', 'Clear search')}
                  containerClassName="flex-1"
                  placeholder={t(
                    locale,
                    'ابحث لإضافة صنف للفاتورة أو امسح الباركود...',
                    'Search medicine to add or scan barcode...'
                  )}
                />
                <Button
                  variant="secondary"
                  onClick={() => setScannerOpen(true)}
                  icon={<Camera className="w-4 h-4 text-ink-secondary" />}
                  className="shrink-0"
                >
                  <span className="hidden sm:inline">{t(locale, 'باركود', 'Scan')}</span>
                </Button>
              </div>

              {matchingDrugs.length > 0 && (
                <div className="absolute z-20 inset-x-0 mt-1.5 bg-surface rounded-lg border border-border-strong shadow-ps-elevated divide-y divide-border overflow-hidden">
                  {matchingDrugs.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToInvoice(p)}
                      className="w-full px-4 py-3 text-start hover:bg-primary-soft flex items-center justify-between gap-3 text-sm transition-colors"
                    >
                      <span className="font-medium text-ink-primary truncate">{p.name}</span>
                      <span className="text-xs text-primary font-medium shrink-0 ps-num">
                        {t(locale, 'جمهور:', 'Public:')} {formatMoney(p.defaultBoxSalePrice, locale)}{' '}
                        {currencyShort} • + {t(locale, 'إضافة', 'Add')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Invoice Line Items */}
          {lines.length === 0 ? (
            <div className="bg-surface border border-dashed border-border-strong rounded-[10px] px-4 sm:px-5 py-7 sm:py-8 text-center space-y-3 overflow-hidden">
              <p className="text-sm font-medium text-ink-primary">
                {t(
                  locale,
                  'اختر الأصناف من شريط البحث بالأعلى أو أضف صنفاً سريعاً:',
                  'Search medicines above or tap a quick-pick item:'
                )}
              </p>
              <div className="flex flex-wrap justify-center gap-2 min-w-0">
                {products.slice(0, 4).map((p) => (
                  <Button
                    key={p.id}
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="w-3.5 h-3.5 text-primary" />}
                    onClick={() => addProductToInvoice(p)}
                    className="max-w-full"
                  >
                    <span className="truncate">{p.name}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-surface border border-border rounded-[10px] overflow-hidden divide-y divide-border">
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

                const bestPrior = canSeeCostAnalytics
                  ? supplierIntel.productComparisons[line.productId]?.cheapestOffer
                  : null;
                const priceDiff =
                  bestPrior && bestPrior.bestNetCostPerBox > 0
                    ? roundMoney(calc.netCostPerBox - bestPrior.bestNetCostPerBox)
                    : 0;

                return (
                  <div key={line.productId} className="p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="ps-stamp">#{idx + 1}</span>
                        <span className="font-semibold text-[15px] text-ink-primary truncate">
                          {line.productName}
                        </span>
                      </div>
                      <IconActionButton
                        variant="danger"
                        label={t(locale, 'حذف الصنف', 'Remove item')}
                        icon={<Trash2 className="w-4 h-4" />}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <NumericInput
                        size="sm"
                        label={t(locale, 'المستلم', 'Received')}
                        min={1}
                        decimal={false}
                        align="center"
                        value={line.receivedBoxes}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value || 0));
                          updateLine({
                            receivedBoxes: v,
                            orderedBoxes: Math.max(v, line.orderedBoxes),
                          });
                        }}
                      />
                      <NumericInput
                        size="sm"
                        label={t(locale, 'بونص مجاني', 'Bonus free')}
                        min={0}
                        decimal={false}
                        align="center"
                        value={line.bonusBoxes}
                        onChange={(e) =>
                          updateLine({ bonusBoxes: Math.max(0, Number(e.target.value || 0)) })
                        }
                      />
                      <NumericInput
                        size="sm"
                        label={t(locale, 'سعر الجمهور', 'Public price')}
                        min={0.5}
                        step="0.25"
                        align="center"
                        suffix={currencyShort}
                        disabled={!canEditPrice}
                        value={line.publicPricePerBox}
                        onChange={(e) =>
                          updateLine({
                            publicPricePerBox: Math.max(0, Number(e.target.value || 0)),
                          })
                        }
                      />
                      <NumericInput
                        size="sm"
                        label={t(locale, 'خصم الصيدلي', 'Discount')}
                        min={0}
                        max={99}
                        step="0.5"
                        align="center"
                        suffix="%"
                        disabled={!canEditPrice}
                        value={line.pharmacistDiscountPct}
                        onChange={(e) =>
                          updateLine({
                            pharmacistDiscountPct: Math.max(0, Number(e.target.value || 0)),
                          })
                        }
                      />
                      <DateField
                        size="sm"
                        label={t(locale, 'الصلاحية', 'Expiry')}
                        required
                        value={line.expiryDate}
                        onChange={(e) => updateLine({ expiryDate: e.target.value })}
                      />
                      <TextField
                        size="sm"
                        label={t(locale, 'التشغيلة', 'Batch / LOT')}
                        dir="ltr"
                        monospace
                        value={line.batchNumber}
                        onChange={(e) => updateLine({ batchNumber: e.target.value })}
                        className="text-center"
                      />
                    </div>

                    {/* Calculated Summary Strip */}
                    <div className="bg-subtle/70 border border-border rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ps-num">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
                        <span>
                          {t(locale, 'يدخل المخزن:', 'Stock in:')}{' '}
                          <strong className="font-semibold text-ink-primary">
                            {calc.totalBoxesEnteredStock} {t(locale, 'علبة', 'boxes')}
                          </strong>
                        </span>
                        <span>
                          {t(locale, 'صافي العلبة:', 'Net/box:')}{' '}
                          <strong className="font-semibold text-primary">
                            {formatMoney(calc.netCostPerBox, locale)} {currencyLabel}
                          </strong>
                        </span>
                        <span className="text-success font-medium">
                          {t(locale, 'ربح العلبة:', 'Profit/box:')}{' '}
                          {formatMoney(calc.expectedProfitPerBox, locale)} {currencyShort} (
                          <bdi dir="ltr">{calc.realProfitMarginPct}%</bdi>)
                        </span>
                      </div>
                      <span className="text-ink-primary font-semibold text-sm">
                        {formatMoney(calc.lineTotalCost, locale)} {currencyLabel}
                      </span>
                    </div>

                    {/* Concise Historical Price Comparison */}
                    {bestPrior && bestPrior.bestNetCostPerBox > 0 && (
                      <div
                        className={`text-xs ps-num flex flex-wrap items-center justify-between gap-2 ${
                          priceDiff > 0.05
                            ? 'text-warning'
                            : priceDiff < -0.05
                              ? 'text-success'
                              : 'text-ink-muted'
                        }`}
                      >
                        <span>
                          {t(locale, 'أفضل صافي سابق:', 'Best prior net:')}{' '}
                          <strong className="font-medium">
                            {formatMoney(bestPrior.bestNetCostPerBox, locale)} {currencyShort}
                          </strong>{' '}
                          ({bestPrior.supplierName})
                        </span>
                        {priceDiff > 0.05 && (
                          <span className="font-medium">
                            {t(
                              locale,
                              `أغلى بـ ${formatMoney(priceDiff, locale)} ج/علبة`,
                              `${formatMoney(priceDiff, locale)} EGP higher/box`
                            )}
                          </span>
                        )}
                        {priceDiff < -0.05 && (
                          <span className="font-medium">
                            {t(
                              locale,
                              `أوفر بـ ${formatMoney(Math.abs(priceDiff), locale)} ج/علبة`,
                              `Saves ${formatMoney(Math.abs(priceDiff), locale)} EGP/box`
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Clean Light Settlement Bar */}
              <div className="p-4 sm:p-5 bg-subtle/60 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                <div className="sm:col-span-3 ps-num space-y-0.5">
                  <div className="text-xs text-ink-muted">
                    {t(locale, 'إجمالي الفاتورة', 'Invoice total')}
                  </div>
                  <div className="text-2xl font-bold text-primary leading-tight">
                    {formatMoney(invoiceSubtotal, locale)}{' '}
                    <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
                  </div>
                  <div className="text-xs text-ink-secondary">
                    {t(locale, 'المتبقي آجل:', 'Credit:')}{' '}
                    <span className={remainingCredit > 0 ? 'text-warning font-medium' : ''}>
                      {formatMoney(remainingCredit, locale)} {currencyShort}
                    </span>
                  </div>
                </div>

                <NumericInput
                  id="purchase-paid-amount"
                  label={t(locale, 'المسدد الآن (فارغ = نقدي)', 'Paid now (empty = cash)')}
                  min={0}
                  max={invoiceSubtotal}
                  step="0.5"
                  suffix={currencyShort}
                  containerClassName="sm:col-span-5"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder={formatMoney(invoiceSubtotal, locale)}
                />

                <div className="sm:col-span-4">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    disabled={!canCreatePurchase}
                    icon={<Check className="w-4 h-4" />}
                  >
                    {t(locale, 'اعتماد وتغذية المخزن', 'Save & Update Stock')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      {/* TAB 2: SUPPLIERS */}
      {subTab === 'suppliers' && (
        <div className="space-y-5">
          {/* Flat 4-Column Supplier Intelligence Summary Strip */}
          {canSeeCostAnalytics && supplierIntel.grandTotalNetSpend > 0 && (
            <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-border">
                <div className="p-4 space-y-1">
                  <div className="text-xs text-ink-muted">
                    {t(locale, 'أعلى مورد توريداً', 'Top supplier (volume)')}
                  </div>
                  <div className="font-semibold text-[15px] text-ink-primary truncate">
                    {supplierIntel.topSupplierByVolume?.supplierName || '—'}
                  </div>
                  {supplierIntel.topSupplierByVolume && (
                    <div className="text-xs text-ink-secondary ps-num">
                      {formatMoney(supplierIntel.topSupplierByVolume.totalNetSpend, locale)}{' '}
                      {currencyShort} (
                      <bdi dir="ltr">{supplierIntel.topSupplierByVolume.spendSharePct}%</bdi>)
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-1">
                  <div className="text-xs text-ink-muted">
                    {t(locale, 'أوفر مورد فعلياً', 'Best net savings')}
                  </div>
                  <div className="font-semibold text-[15px] text-ink-primary truncate">
                    {supplierIntel.cheapestSupplier?.supplierName || '—'}
                  </div>
                  {supplierIntel.cheapestSupplier && (
                    <div className="text-xs text-success font-medium ps-num">
                      {t(locale, 'خصم فعلي:', 'Eff. savings:')}{' '}
                      <bdi dir="ltr">
                        {supplierIntel.cheapestSupplier.weightedEffectiveSavingsPct}%
                      </bdi>
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-1">
                  <div className="text-xs text-ink-muted">
                    {t(locale, 'الأكثر في البونص', 'Top free bonus')}
                  </div>
                  <div className="font-semibold text-[15px] text-ink-primary truncate">
                    {supplierIntel.topBonusSupplier?.supplierName || '—'}
                  </div>
                  <div className="text-xs text-ink-secondary ps-num">
                    {supplierIntel.topBonusSupplier
                      ? `${formatMoney(supplierIntel.topBonusSupplier.totalBonusBoxes, locale)} ${t(locale, 'علبة بونص', 'bonus boxes')}`
                      : t(locale, 'لا يوجد بونص بعد', 'No bonus yet')}
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <div className="text-xs text-ink-muted">
                    {t(locale, 'الربح المتوقع من التوريدات', 'Est. supply profit')}
                  </div>
                  <div className="font-semibold text-base text-primary ps-num">
                    {formatMoney(supplierIntel.grandEstimatedGrossProfit, locale)} {currencyLabel}
                  </div>
                  <div className="text-xs text-ink-secondary ps-num">
                    {t(locale, 'إجمالي المشتريات:', 'Total:')}{' '}
                    {formatMoney(supplierIntel.grandTotalNetSpend, locale)} {currencyShort}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Unified Ruled Suppliers Operational List */}
          <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
            {suppliers.length === 0 ? (
              <EmptyState
                icon={<Truck className="w-6 h-6" />}
                title={t(locale, 'لا يوجد موردون مسجلون بعد', 'No suppliers yet')}
                description={t(
                  locale,
                  'أضف أول مخزن أو مورد لتسجيل الفواتير ومتابعة المديونيات.',
                  'Add your first distributor to record invoices and track balances.'
                )}
                action={
                  canManageSuppliers ? (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Plus className="w-4 h-4" />}
                      onClick={() => setShowAddSupplier(true)}
                    >
                      {t(locale, 'إضافة مورد', 'Add Supplier')}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="divide-y divide-border">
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
                    <div key={sup.id} className="px-4 sm:px-5 py-4 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-semibold text-[15px] text-ink-primary">
                              {sup.name}
                            </h3>
                            {isCheapest && (
                              <Badge tone="success">{t(locale, 'الأوفر سعراً', 'Best Cost')}</Badge>
                            )}
                            {isTopVolume && (
                              <Badge tone="primary">{t(locale, 'الأعلى توريداً', 'Top Volume')}</Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
                            <span>
                              {t(locale, 'المندوب:', 'Rep:')}{' '}
                              <span className="text-ink-secondary">
                                {sup.representativeName || t(locale, 'غير محدد', 'Not set')}
                              </span>
                            </span>
                            {(sup.phone || sup.whatsapp) && (
                              <CopyPhoneChip
                                phone={sup.phone || sup.whatsapp!}
                                whatsapp={sup.whatsapp || sup.phone}
                              />
                            )}
                            <span>
                              {t(locale, 'السداد:', 'Terms:')}{' '}
                              <span className="text-ink-secondary">
                                {sup.paymentTermsDays === 0
                                  ? t(locale, 'نقدي', 'Cash')
                                  : `${sup.paymentTermsDays} ${t(locale, 'يوم', 'days')}`}
                              </span>
                            </span>
                            {canSeeCostAnalytics && perf && perf.totalBoxesSupplied > 0 && (
                              <span className="ps-num">
                                {t(locale, 'خصم فعلي:', 'Eff. disc:')}{' '}
                                <bdi dir="ltr" className="text-success font-medium">
                                  {perf.weightedEffectiveSavingsPct}%
                                </bdi>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 pt-2 lg:pt-0 border-t lg:border-t-0 border-border">
                          {canSeeCostAnalytics && perf && perf.totalBoxesSupplied > 0 && (
                            <div className="flex items-baseline gap-4 ps-num text-xs">
                              <div>
                                <div className="text-ink-muted">{t(locale, 'المسحوبات', 'Purchases')}</div>
                                <div className="text-sm font-semibold text-ink-primary">
                                  {formatMoney(perf.totalNetSpend, locale)} {currencyShort}
                                </div>
                              </div>
                              <div>
                                <div className="text-ink-muted">{t(locale, 'ربح متوقع', 'Est. profit')}</div>
                                <div className="text-sm font-semibold text-success">
                                  {formatMoney(perf.estimatedGrossProfit, locale)} {currencyShort}
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="text-start lg:text-end ps-num">
                            <div className="text-xs text-ink-muted">{t(locale, 'المديونية', 'Balance due')}</div>
                            <div
                              className={`text-base font-semibold leading-tight ${
                                sup.balanceDue > 0 ? 'text-warning' : 'text-success'
                              }`}
                            >
                              {formatMoney(sup.balanceDue, locale)} {currencyLabel}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Actions Row */}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<FileText className="w-3.5 h-3.5 text-ink-secondary" />}
                          onClick={() => {
                            setHistorySupplierFilter(sup.id);
                            setSubTab('history');
                          }}
                        >
                          {t(locale, 'مسحوبات المورد', 'Supplies')}
                        </Button>

                        {canManageSuppliers && sup.balanceDue > 0 && (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<Wallet className="w-3.5 h-3.5" />}
                            onClick={() => {
                              setPayingSupplierId(sup.id);
                              setPaySupplierAmt(String(sup.balanceDue));
                            }}
                            className="ms-auto"
                          >
                            {t(locale, 'تسجيل سداد', 'Pay')}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: INVOICE HISTORY & PRICE COMPARISON */}
      {subTab === 'history' && (
        <div className="space-y-4">
          {/* Plain Inline Filter Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <SelectField
              aria-label={t(locale, 'تصفية حسب المورد', 'Filter by supplier')}
              containerClassName="sm:col-span-5"
              value={historySupplierFilter}
              onChange={(e) => setHistorySupplierFilter(e.target.value)}
            >
              <option value="ALL">
                {t(locale, 'كل الموردين', 'All Suppliers')} ({purchases.length})
              </option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>

            <SearchInput
              containerClassName="sm:col-span-7"
              value={historySearchQuery}
              onValueChange={setHistorySearchQuery}
              clearLabel={t(locale, 'مسح البحث', 'Clear search')}
              placeholder={t(
                locale,
                'ابحث باسم الدواء لمقارنة أسعاره أو برقم الفاتورة...',
                'Search medicine to compare prices or invoice #...'
              )}
            />
          </div>

          {historySupplierFilter !== 'ALL' && (
            <div className="px-4 py-2.5 bg-surface border border-border rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs ps-num">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
                <span className="font-semibold text-ink-primary">
                  {suppliers.find((s) => s.id === historySupplierFilter)?.name}
                </span>
                <span>
                  {filteredSupplierStats.invoicesCount} {t(locale, 'فواتير', 'inv')} •{' '}
                  {formatMoney(filteredSupplierStats.totalBoxes, locale)}{' '}
                  {t(locale, 'علبة', 'boxes')}
                </span>
                {canSeeCostAnalytics && (
                  <>
                    <span className="text-primary font-medium">
                      {t(locale, 'الصافي:', 'Net:')} {formatMoney(filteredSupplierStats.totalCost, locale)}{' '}
                      {currencyShort}
                    </span>
                    <span className="text-success font-medium">
                      {t(locale, 'ربح متوقع:', 'Est. profit:')}{' '}
                      {formatMoney(filteredSupplierStats.estProfit, locale)} {currencyShort}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistorySupplierFilter('ALL')}
                className="ps-link text-xs"
              >
                {t(locale, 'عرض الكل', 'Show all')}
              </button>
            </div>
          )}

          {/* Head-to-Head Medicine Supplier Price Comparison */}
          {medicineComparisonsForQuery.length > 0 && (
            <div className="space-y-3">
              {medicineComparisonsForQuery.map((comp) => (
                <div
                  key={comp.productId}
                  className="bg-surface border border-border rounded-[10px] overflow-hidden"
                >
                  <div className="px-4 py-3 bg-subtle/60 border-b border-border flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="font-semibold text-sm text-ink-primary">
                      {t(locale, 'مقارنة أسعار الموردين:', 'Supplier comparison:')}{' '}
                      <BidiText text={comp.productName} />
                    </h3>
                    {comp.maxSavingsPerBox > 0 && (
                      <Badge tone="success" className="ps-num">
                        {t(
                          locale,
                          `يوفر حتى ${formatMoney(comp.maxSavingsPerBox, locale)} ج/علبة`,
                          `Saves up to ${formatMoney(comp.maxSavingsPerBox, locale)} EGP/box`
                        )}
                      </Badge>
                    )}
                  </div>

                  <div className="divide-y divide-border">
                    {comp.offers.map((offer) => (
                      <div
                        key={`${offer.productId}-${offer.supplierId}`}
                        className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ps-num ${
                          offer.isCheapestForProduct ? 'bg-success-soft/45' : ''
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-ink-primary">
                              {offer.supplierName}
                            </span>
                            {offer.isCheapestForProduct && comp.offers.length >= 2 && (
                              <Badge tone="success">
                                {t(locale, 'الأرخص', 'Lowest')}
                              </Badge>
                            )}
                            {offer.lastInvoiceNumber && (
                              <span className="ps-stamp">{offer.lastInvoiceNumber}</span>
                            )}
                          </div>
                          <div className="text-ink-muted flex flex-wrap items-center gap-x-3 gap-y-0.5">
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
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-5 shrink-0">
                          <div className="text-start sm:text-end">
                            <div className="text-ink-muted">{t(locale, 'صافي التكلفة', 'Net cost')}</div>
                            <div className="text-sm font-semibold text-primary">
                              {formatMoney(offer.bestNetCostPerBox, locale)} {currencyLabel}
                            </div>
                          </div>
                          <div className="text-start sm:text-end">
                            <div className="text-ink-muted">{t(locale, 'ربح العلبة', 'Profit/box')}</div>
                            <div className="text-sm font-semibold text-success">
                              {formatMoney(offer.profitPerBox, locale)} {currencyShort}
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

          {/* Unified Ruled Purchase Invoices List */}
          <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
            {filteredPurchases.length === 0 ? (
              <EmptyState
                icon={<FileText className="w-6 h-6" />}
                title={
                  purchases.length === 0
                    ? t(locale, 'لا توجد فواتير مشتريات بعد', 'No purchase invoices yet')
                    : t(locale, 'لا توجد فواتير مطابقة', 'No matching invoices')
                }
                description={
                  purchases.length === 0
                    ? t(
                        locale,
                        'سجّل أول فاتورة شراء لتغذية المخزن وحساب صافي التكلفة.',
                        'Record your first supplier invoice to restock and track net cost.'
                      )
                    : t(
                        locale,
                        'جرّب اختيار «كل الموردين» أو مسح كلمة البحث.',
                        'Try selecting All Suppliers or clearing your search.'
                      )
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {filteredPurchases.map((pur) => (
                  <div key={pur.id} className="px-4 sm:px-5 py-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedPurchase(pur)}
                          className="ps-stamp hover:border-primary hover:text-primary transition-colors cursor-pointer"
                        >
                          {pur.invoiceNumber}
                        </button>
                        <span className="font-semibold text-sm text-ink-primary">
                          {pur.supplierName}
                        </span>
                        {pur.isReturn && (
                          <Badge tone="danger">{t(locale, 'مرتجع مورد', 'Return')}</Badge>
                        )}
                        <span className="text-xs text-ink-muted ps-num">
                          {new Date(pur.createdAt).toLocaleDateString(
                            locale === 'en' ? 'en-EG' : 'ar-EG'
                          )}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 ps-num shrink-0">
                        <span className="font-semibold text-sm text-primary">
                          {formatMoney(pur.subtotalCost, locale)} {currencyLabel}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Eye className="w-3.5 h-3.5" />}
                          onClick={() => setSelectedPurchase(pur)}
                        >
                          {t(locale, 'التفاصيل', 'Details')}
                        </Button>
                      </div>
                    </div>

                    <div className="text-xs text-ink-secondary leading-relaxed">
                      {pur.items
                        .map((i) => {
                          const base = `${i.productName}: ${i.receivedBoxes} ${t(locale, 'علبة', 'box')}${
                            i.bonusBoxes > 0 ? ` (+${i.bonusBoxes} ${t(locale, 'بونص', 'bonus')})` : ''
                          }`;
                          if (!canSeeCostAnalytics) return base;
                          return `${base} [${t(locale, 'صافي', 'net')} ${formatMoney(i.netCostPerBox, locale)}]`;
                        })
                        .join(locale === 'en' ? ' • ' : ' • ')}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs ps-num">
                      <span className="text-success">
                        {t(locale, 'المدفوع:', 'Paid:')} {formatMoney(pur.paidAmount, locale)}{' '}
                        {currencyLabel}
                      </span>
                      <span className={pur.remainingAmount > 0 ? 'text-warning font-medium' : 'text-ink-muted'}>
                        {t(locale, 'المتبقي:', 'Remaining:')}{' '}
                        {formatMoney(pur.remainingAmount, locale)} {currencyLabel}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Camera Scanner Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title={t(locale, 'مسح باركود الصنف لإضافته للفاتورة', 'Scan barcode to add item')}
        onDetected={(code) => {
          const match = products.find((p) => p.barcode === code.trim());
          if (match) {
            addProductToInvoice(match);
          } else {
            showToast(
              t(
                locale,
                `الصنف (${code}) غير مسجل بعد — أضفه من تبويب المخزون أولاً.`,
                `Item (${code}) not found — add it from Inventory first.`
              ),
              'info'
            );
          }
        }}
      />

      {/* Add Supplier Modal */}
      <Modal
        isOpen={showAddSupplier}
        onClose={() => setShowAddSupplier(false)}
        title={t(locale, 'إضافة مورد / مخزن أدوية', 'Add Supplier / Distributor')}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="md"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-4">
          <TextField
            label={t(locale, 'اسم المخزن / الشركة', 'Supplier / Company Name')}
            required
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
            placeholder={t(locale, 'مثال: مخزن النور للأدوية', 'e.g. Al-Nour Pharma')}
          />

          <TextField
            label={t(locale, 'اسم المندوب', 'Representative Name')}
            value={supRep}
            onChange={(e) => setSupRep(e.target.value)}
            placeholder={t(locale, 'اسم المندوب المسؤول', 'Sales rep name')}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <TextField
              label={t(locale, 'موبايل المندوب / واتساب', 'Rep Phone / WhatsApp')}
              type="tel"
              dir="ltr"
              monospace
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              placeholder="010xxxxxxxx"
            />
            <NumericInput
              label={t(locale, 'فترة السماح', 'Payment terms')}
              min={0}
              decimal={false}
              suffix={t(locale, 'يوم', 'days')}
              value={supTerms}
              onChange={(e) => setSupTerms(e.target.value)}
              placeholder="15"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setShowAddSupplier(false)}>
              {t(locale, 'إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {t(locale, 'حفظ المورد', 'Save Supplier')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Pay Supplier Modal */}
      <Modal
        isOpen={Boolean(payingSupplierId)}
        onClose={() => setPayingSupplierId(null)}
        title={t(locale, 'تسجيل دفعة سداد للمورد', 'Record Supplier Payment')}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="sm"
      >
        <form onSubmit={handlePaySupplier} className="space-y-4">
          <NumericInput
            label={t(locale, 'المبلغ المسدد', 'Amount paid')}
            min={1}
            step="0.5"
            required
            align="center"
            suffix={currencyLabel}
            value={paySupplierAmt}
            onChange={(e) => setPaySupplierAmt(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayingSupplierId(null)}>
              {t(locale, 'إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {t(locale, 'تأكيد السداد', 'Confirm Payment')}
            </Button>
          </div>
        </form>
      </Modal>

      <PurchaseInvoiceDetailsModal
        purchase={selectedPurchase}
        onClose={() => setSelectedPurchase(null)}
      />
    </div>
  );
};
