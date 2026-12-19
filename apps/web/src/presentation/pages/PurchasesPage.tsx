import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  Check,
  FileText,
  Gift,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  calculatePurchaseLineCost,
  hasPermission,
  roundMoney,
  type Product,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import {
  OfflinePharmacyService,
  type PurchaseDraftItem,
} from '../../application/OfflinePharmacyService';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';

function defaultExpiryOneYearAhead(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const PurchasesPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast, locale } = useApp();
  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const currencyShort = t(locale, 'ج', 'EGP');
  const canCreatePurchase = activeUser ? hasPermission(activeUser, 'PURCHASE_CREATE') : false;
  const canEditPrice = activeUser ? hasPermission(activeUser, 'PURCHASE_EDIT_PRICE') : false;
  const canManageSuppliers = activeUser ? hasPermission(activeUser, 'SUPPLIERS_MANAGE') : false;
  const [subTab, setSubTab] = useState<'new' | 'suppliers' | 'history'>(
    canCreatePurchase ? 'new' : 'suppliers'
  );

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

  // Invoice Header State
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [isReturnInvoice, setIsReturnInvoice] = useState(false);
  const [lines, setLines] = useState<(PurchaseDraftItem & { productName: string })[]>([]);
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [drugQuery, setDrugQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Add Supplier Modal
  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supRep, setSupRep] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supTerms, setSupTerms] = useState('15');

  // Pay Supplier Modal
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);
  const [paySupplierAmt, setPaySupplierAmt] = useState('');

  const activeSupplierId = selectedSupplierId || suppliers[0]?.id || '';

  const matchingDrugs = useMemo(() => {
    const q = drugQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          p.activeIngredient.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [products, drugQuery]);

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
                    ? 'bg-white text-brand-800'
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
          <div className="ps-card overflow-hidden">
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
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={t(locale, 'حذف السطر', 'Remove line')}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-ps-muted hover:text-red-700 hover:bg-red-50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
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
                          {currencyShort} ({calc.realProfitMarginPct}%) •{' '}
                          {t(locale, 'الإجمالي:', 'Line:')}{' '}
                          <span className="text-ps-navy text-sm font-black">
                            {calc.lineTotalCost} {currencyLabel}
                          </span>
                        </div>
                      </div>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {suppliers.map((sup) => (
              <div key={sup.id} className="ps-card overflow-hidden flex flex-col justify-between">
                <div className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-base text-ps-navy truncate">{sup.name}</h3>
                    <p className="text-xs text-ps-muted font-semibold mt-0.5">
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
                      {sup.balanceDue}{' '}
                      <span className="text-xs font-bold">{currencyLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-ps-recessed border-t border-ps-border">
                  {sup.phone && (
                    <a
                      href={`tel:${sup.phone}`}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-ps-strong text-ps-navy text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                      <span>{t(locale, 'اتصال', 'Call')}</span>
                    </a>
                  )}
                  {sup.whatsapp && (
                    <a
                      href={`https://wa.me/${sup.whatsapp.replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{t(locale, 'واتساب نواقص', 'WhatsApp')}</span>
                    </a>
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
            ))}
          </div>
        </div>
      )}

      {/* Purchase Invoices History Tab */}
      {subTab === 'history' && (
        <div className="space-y-3">
          {purchases.length === 0 ? (
            <div className="ps-card p-10 text-center space-y-2">
              <FileText className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-extrabold text-ps-navy">
                {t(locale, 'لا توجد فواتير مشتريات مسجلة بعد', 'No purchase invoices yet')}
              </div>
              <p className="text-xs text-ps-muted">
                {t(
                  locale,
                  'ابدأ بتسجيل أول فاتورة شراء لتغذية المخزن وحساب صافي التكلفة.',
                  'Record your first supplier invoice to restock and track true net cost.'
                )}
              </p>
            </div>
          ) : (
            purchases.map((pur) => (
              <div key={pur.id} className="ps-card overflow-hidden">
                <div className="px-4 py-3 bg-ps-recessed border-b border-ps-border flex items-start sm:items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="ps-stamp bg-white font-bold">{pur.invoiceNumber}</span>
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
                  <div className="font-black text-base text-brand-800 ps-num">
                    {pur.subtotalCost} <span className="text-xs font-bold">{currencyLabel}</span>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {pur.items.map((i) => (
                      <span
                        key={i.id}
                        className="px-2.5 py-1 rounded-md bg-ps-recessed border border-ps-border text-slate-700 font-semibold ps-num"
                      >
                        <strong className="text-ps-navy">{i.productName}</strong>: {i.receivedBoxes}{' '}
                        {t(locale, 'علبة', 'box')}
                        {i.bonusBoxes > 0 ? ` + ${i.bonusBoxes} ${t(locale, 'بونص', 'bonus')}` : ''} (
                        {t(locale, 'صافي', 'net')} {i.netCostPerBox} {currencyShort})
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-ps-border text-xs font-bold ps-num">
                    <span className="text-emerald-800">
                      {t(locale, 'المدفوع:', 'Paid:')} {pur.paidAmount} {currencyLabel}
                    </span>
                    <span className={pur.remainingAmount > 0 ? 'text-amber-700' : 'text-ps-muted'}>
                      {t(locale, 'المتبقي آجل:', 'Remaining credit:')} {pur.remainingAmount}{' '}
                      {currencyLabel}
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
    </div>
  );
};
