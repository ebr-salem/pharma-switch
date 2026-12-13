import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  Check,
  Gift,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  calculatePurchaseLineCost,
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

function defaultExpiryOneYearAhead(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const PurchasesPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast } = useApp();
  const [subTab, setSubTab] = useState<'new' | 'suppliers' | 'history'>('new');

  const suppliers = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.suppliers.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const products = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const purchases = useLiveQuery(async () => {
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
    <div className="p-3 sm:p-5 max-w-5xl mx-auto space-y-4">
      {/* Sub-navigation */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex bg-white border border-slate-200 p-1 rounded-2xl text-xs sm:text-sm font-bold shadow-sm">
          <button
            type="button"
            onClick={() => setSubTab('new')}
            className={`px-4 py-2 rounded-xl transition-all ${
              subTab === 'new' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
            }`}
          >
            + فاتورة شراء سريعة
          </button>
          <button
            type="button"
            onClick={() => setSubTab('suppliers')}
            className={`px-4 py-2 rounded-xl transition-all ${
              subTab === 'suppliers' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
            }`}
          >
            الموردون والمديونيات ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-4 py-2 rounded-xl transition-all ${
              subTab === 'history' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
            }`}
          >
            سجل الفواتير ({purchases.length})
          </button>
        </div>
      </div>

      {subTab === 'new' && (
        <form onSubmit={handleSavePurchase} className="space-y-4">
          {/* Header Card: Supplier + Invoice Number + Receive/Return toggle */}
          <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-teal-700" />
                <span>تسجيل فاتورة مخزن / مورد (بحساب البونص التلقائي)</span>
              </h2>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 bg-red-50 px-3 py-1.5 rounded-xl border border-red-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isReturnInvoice}
                  onChange={(e) => setIsReturnInvoice(e.target.checked)}
                  className="accent-red-600"
                />
                <span>مرتجع لمورد</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <label className="block text-xs font-bold text-slate-600 mb-1">المخزن / المورد</label>
                <div className="flex gap-2">
                  <select
                    value={activeSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (مديونية: {s.balanceDue} ج)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowAddSupplier(true)}
                    className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold shrink-0"
                  >
                    + مورد
                  </button>
                </div>
              </div>

              <div className="sm:col-span-6">
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  رقم فاتورة المورد (اختياري)
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="مثال: INV-90452"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>

            {/* Fast Add Drug to Purchase Invoice */}
            <div className="relative pt-1">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={drugQuery}
                    onChange={(e) => setDrugQuery(e.target.value)}
                    placeholder="ابحث لإضافة صنف للفاتورة أو امسح الباركود..."
                    className="w-full pr-10 pl-4 py-3 rounded-2xl bg-slate-50 border border-slate-300 text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="px-4 py-3 rounded-2xl bg-teal-700 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  <span>باركود</span>
                </button>
              </div>

              {matchingDrugs.length > 0 && (
                <div className="absolute z-20 inset-x-0 mt-1 bg-white rounded-2xl border border-slate-200 shadow-xl divide-y divide-slate-100 overflow-hidden">
                  {matchingDrugs.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToInvoice(p)}
                      className="w-full px-4 py-3 text-right hover:bg-teal-50 flex items-center justify-between text-sm font-bold"
                    >
                      <span>{p.name}</span>
                      <span className="text-xs text-teal-700">
                        سعر الجمهور: {p.defaultBoxSalePrice} ج.م + إضافة
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Purchase Items List with Live Bonus Net Cost Calculation */}
          {lines.length === 0 ? (
            <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center space-y-3">
              <p className="text-sm font-bold text-slate-600">
                اختر الأصناف من شريط البحث بالأعلى أو اضغط على صنف سريع للتجربة:
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {products.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToInvoice(p)}
                    className="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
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
                  <div
                    key={line.productId}
                    className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm sm:text-base text-slate-900">
                        {idx + 1}. {line.productName}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Fast Horizontal Grid: Qty, Bonus, Public Price, Pharm Discount %, Expiry, Batch */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                      <div>
                        <label className="block font-bold text-slate-600 mb-1">الكمية المستلمة (علبة)</label>
                        <input
                          type="number"
                          min={1}
                          value={line.receivedBoxes}
                          onChange={(e) => {
                            const v = Math.max(0, Number(e.target.value || 0));
                            updateLine({ receivedBoxes: v, orderedBoxes: Math.max(v, line.orderedBoxes) });
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-sm text-center"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-emerald-700 mb-1 flex items-center gap-1">
                          <Gift className="w-3.5 h-3.5" />
                          <span>بونص مجاني</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={line.bonusBoxes}
                          onChange={(e) =>
                            updateLine({ bonusBoxes: Math.max(0, Number(e.target.value || 0)) })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/50 font-black text-sm text-center text-emerald-900"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-600 mb-1">سعر الجمهور للعلبة</label>
                        <input
                          type="number"
                          min={0.5}
                          step="0.25"
                          value={line.publicPricePerBox}
                          onChange={(e) =>
                            updateLine({ publicPricePerBox: Math.max(0, Number(e.target.value || 0)) })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-sm text-center"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-600 mb-1">خصم الصيدلي %</label>
                        <input
                          type="number"
                          min={0}
                          max={99}
                          step="0.5"
                          value={line.pharmacistDiscountPct}
                          onChange={(e) =>
                            updateLine({
                              pharmacistDiscountPct: Math.max(0, Number(e.target.value || 0)),
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-sm text-center"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-600 mb-1">تاريخ الصلاحية</label>
                        <input
                          type="date"
                          required
                          value={line.expiryDate}
                          onChange={(e) => updateLine({ expiryDate: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-bold text-xs"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-600 mb-1">رقم التشغيلة</label>
                        <input
                          type="text"
                          value={line.batchNumber}
                          onChange={(e) => updateLine({ batchNumber: e.target.value })}
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs"
                        />
                      </div>
                    </div>

                    {/* Live Net Cost & Real Profit Summary Strip */}
                    <div className="bg-teal-50/80 border border-teal-100 rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-x-3 space-x-reverse">
                        <span className="text-slate-600">
                          يدخل المخزن: <strong className="text-slate-900">{calc.totalBoxesEnteredStock} علب</strong>
                        </span>
                        <span className="text-slate-600">
                          صافي تكلفة العلبة الفعلي:{' '}
                          <strong className="text-teal-800 text-sm">{calc.netCostPerBox} ج.م</strong>
                        </span>
                      </div>
                      <div className="font-extrabold text-emerald-800">
                        ربح العلبة: {calc.expectedProfitPerBox} ج ({calc.realProfitMarginPct}%) • إجمالي السطر:{' '}
                        <span className="text-slate-950 text-sm">{calc.lineTotalCost} ج.م</span>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Invoice Total & Payment Settlement Footer */}
              <div className="bg-slate-900 text-white rounded-3xl p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <div>
                    <div className="text-xs text-slate-300">إجمالي فاتورة المورد</div>
                    <div className="text-2xl font-black text-teal-300">{invoiceSubtotal} ج.م</div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      المبلغ المسدد الآن (اتركه فارغاً للسداد النقدي الكامل، أو 0 للآجل)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={invoiceSubtotal}
                      step="0.5"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      placeholder={`نقدي بالكامل (${invoiceSubtotal} ج)`}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-bold text-sm"
                    />
                  </div>
                  <div className="text-left">
                    <button
                      type="submit"
                      className="w-full py-3.5 px-5 rounded-2xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-black text-sm shadow-lg flex items-center justify-center gap-2"
                    >
                      <Check className="w-5 h-5" />
                      <span>اعتماد الفاتورة وتغذية المخزن</span>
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
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddSupplier(true)}
              className="px-4 py-2.5 rounded-2xl bg-teal-700 text-white font-bold text-xs sm:text-sm"
            >
              + إضافة مورد / مخزن جديد
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {suppliers.map((sup) => (
              <div
                key={sup.id}
                className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-extrabold text-base text-slate-900">{sup.name}</h3>
                    <p className="text-xs text-slate-500">
                      المندوب: {sup.representativeName || 'غير محدد'} • شروط السداد:{' '}
                      {sup.paymentTermsDays === 0 ? 'نقدي' : `${sup.paymentTermsDays} يوم`}
                    </p>
                  </div>
                  <div className="text-left">
                    <div className="text-[11px] text-slate-500 font-bold">المديونية المستحقة</div>
                    <div
                      className={`text-lg font-black ${
                        sup.balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {sup.balanceDue} ج.م
                    </div>
                  </div>
                </div>

                {/* Direct Contact & Debt Payment Actions (PRD Page 4) */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                  {sup.phone && (
                    <a
                      href={`tel:${sup.phone}`}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5 text-teal-700" />
                      <span>اتصال بالمندوب</span>
                    </a>
                  )}
                  {sup.whatsapp && (
                    <a
                      href={`https://wa.me/${sup.whatsapp.replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>طلب نواقص واتساب</span>
                    </a>
                  )}
                  {sup.balanceDue > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingSupplierId(sup.id);
                        setPaySupplierAmt(String(sup.balanceDue));
                      }}
                      className="px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-bold mr-auto"
                    >
                      تسجيل سداد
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
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              لا توجد فواتير مشتريات مسجلة بعد.
            </div>
          ) : (
            purchases.map((pur) => (
              <div
                key={pur.id}
                className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-black text-sm text-slate-900">
                      فاتورة {pur.invoiceNumber} — {pur.supplierName}
                    </span>
                    <span className="text-xs text-slate-500 mr-2">
                      ({new Date(pur.createdAt).toLocaleDateString('ar-EG')})
                    </span>
                  </div>
                  <div className="font-black text-base text-teal-800">{pur.subtotalCost} ج.م</div>
                </div>
                <div className="text-xs text-slate-600">
                  {pur.items
                    .map(
                      (i) =>
                        `${i.productName}: ${i.receivedBoxes} علبة${i.bonusBoxes > 0 ? ` + ${i.bonusBoxes} بونص` : ''} (صافي التكلفة ${i.netCostPerBox} ج)`
                    )
                    .join(' • ')}
                </div>
                <div className="text-[11px] font-bold text-slate-500">
                  المدفوع: {pur.paidAmount} ج.م | المتبقي آجل: {pur.remainingAmount} ج.م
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
        title="مسح باركود الصنف لإضافته لفاتورة الشراء"
        onDetected={(code) => {
          const match = products.find((p) => p.barcode === code.trim());
          if (match) {
            addProductToInvoice(match);
          } else {
            showToast(`الصنف (${code}) غير مسجل بعد — أضفه من تبويب المخزن أولاً.`, 'info');
          }
        }}
      />

      {/* Add Supplier Modal */}
      {showAddSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateSupplier}
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base">إضافة مورد / مخزن أدوية</h3>
              <button
                type="button"
                onClick={() => setShowAddSupplier(false)}
                className="p-1.5 rounded-full bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="اسم المخزن / الشركة (مثال: مخزن النور للأدوية)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              value={supRep}
              onChange={(e) => setSupRep(e.target.value)}
              placeholder="اسم المندوب"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="موبايل المندوب / واتساب"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="number"
                min={0}
                value={supTerms}
                onChange={(e) => setSupTerms(e.target.value)}
                placeholder="فترة السماح بالأيام (15)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-teal-700 text-white font-bold text-sm"
            >
              حفظ المورد
            </button>
          </form>
        </div>
      )}

      {/* Pay Supplier Debt Modal */}
      {payingSupplierId && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handlePaySupplier}
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base">تسجيل دفعة سداد للمورد</h3>
              <button
                type="button"
                onClick={() => setPayingSupplierId(null)}
                className="p-1.5 rounded-full bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="number"
              min={1}
              step="0.5"
              required
              value={paySupplierAmt}
              onChange={(e) => setPaySupplierAmt(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-black text-lg text-center"
            />
            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-teal-700 text-white font-bold text-sm"
            >
              تأكيد السداد
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
