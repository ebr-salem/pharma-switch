import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpLeft,
  Banknote,
  Lock,
  PackageSearch,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { computeDailyOwnerSummary, hasPermission } from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { useApp } from '../context/AppContext';

export const DashboardPage: React.FC = () => {
  const { activePharmacy, activeUser, setActiveTab } = useApp();

  const products = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const batches = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.batches.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const sales = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const suppliers = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.suppliers.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const summary = useMemo(
    () =>
      computeDailyOwnerSummary({
        products,
        batches,
        sales,
        suppliers,
      }),
    [products, batches, sales, suppliers]
  );

  const canSeeProfit = activeUser ? hasPermission(activeUser.role, 'VIEW_PROFIT_NUMBERS') : false;

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-5">
      <div>
        <h2 className="font-black text-lg sm:text-xl text-slate-900">
          ملخص الصيدلية اليومي (إجابات فورية بدون جداول معقدة)
        </h2>
        <p className="text-xs text-slate-500">
          يجيب عن الأسئلة الأربعة اليومية لمالك الصيدلية بناءً على التكلفة الفعلية بعد البونص والخصم
        </p>
      </div>

      {/* The 4 Daily Questions Cards (PRD Page 31) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Q1: كم بعت اليوم؟ */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>1. كم بعت اليوم؟</span>
            <Banknote className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {summary.todaySalesTotal} <span className="text-xs font-bold">ج.م</span>
          </div>
          <div className="text-[11px] text-slate-600 font-semibold">
            {summary.todayInvoicesCount} فاتورة • نقدي: {summary.todayPaymentBreakdown.CASH} ج | إنستاباي/إلكتروني:{' '}
            {summary.todayPaymentBreakdown.INSTAPAY +
              summary.todayPaymentBreakdown.WALLET +
              summary.todayPaymentBreakdown.CARD}{' '}
            ج
          </div>
        </div>

        {/* Q2: كم ربحت فعلاً؟ (Protected by Owner Permission!) */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>2. كم ربحت صافي فعلاً؟</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          {canSeeProfit ? (
            <>
              <div className="text-2xl font-black text-emerald-700">
                {summary.todayNetProfit} <span className="text-xs font-bold">ج.م</span>
              </div>
              <div className="text-[11px] text-slate-600 font-semibold">
                هامش الربح الحقيقي بعد البونص: <strong>{summary.todayProfitMarginPct}%</strong>
              </div>
            </>
          ) : (
            <div className="py-2 flex items-center gap-2 text-xs font-bold text-slate-400">
              <Lock className="w-4 h-4" />
              <span>محجوب (يظهر لمالك الصيدلية فقط)</span>
            </div>
          )}
        </div>

        {/* Q3: ماذا أوشك على النفاد أو الانتهاء؟ */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>3. نواقص وصلاحيات حرجة</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="flex items-baseline gap-3">
            <div>
              <span className="text-2xl font-black text-amber-600">
                {summary.lowStockItems.length}
              </span>
              <span className="text-xs font-bold text-slate-600 mr-1">نواقص</span>
            </div>
            <div>
              <span className="text-2xl font-black text-red-600">
                {summary.expiringSoonBatches.length + summary.expiredBatches.length}
              </span>
              <span className="text-xs font-bold text-slate-600 mr-1">صلاحية</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className="text-[11px] font-extrabold text-teal-700 hover:underline flex items-center gap-0.5"
          >
            <span>مراجعة الأصناف في المخزن</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Q4: كم عليّ للموردين وقيمة البضاعة؟ */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>4. مستحقات الموردين والمخزن</span>
            <Truck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-900">
            {summary.totalSupplierPayables} <span className="text-xs font-bold">ج.م للموردين</span>
          </div>
          {canSeeProfit && (
            <div className="text-[11px] text-slate-600 font-semibold">
              تكلفة المخزون الصالح: {summary.totalInventoryCostValue} ج (بسعر البيع:{' '}
              {summary.totalInventoryRetailValue} ج)
            </div>
          )}
        </div>
      </div>

      {/* Actionable Alerts (التنبيهات العملية المختصرة بدل الجداول الطويلة - PRD Page 30) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* What to Order Now (النواقص) */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <PackageSearch className="w-4 h-4 text-teal-700" />
              <span>ماذا يجب شراؤه الآن؟ (تنبيهات النواقص)</span>
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('purchases')}
              className="text-xs font-bold text-teal-700 hover:underline"
            >
              + طلب فاتورة
            </button>
          </div>

          {summary.lowStockItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              ممتاز! جميع الأصناف فوق حد إعادة الطلب.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.lowStockItems.map((item) => (
                <div
                  key={item.productId}
                  className="py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-extrabold text-slate-900">{item.productName}</div>
                    <div className="text-slate-500">
                      المتبقي: <strong className="text-amber-700">{item.availableBoxes} علبة</strong>{' '}
                      (حد الطلب: {item.reorderLevelBoxes})
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-teal-50 text-teal-900 font-bold border border-teal-100">
                    مقترح طلب {item.suggestedOrderBoxes} علب
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Expiry Protection (حماية رأس المال من الهالك) */}
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
            <AlertOctagon className="w-4 h-4 text-red-600" />
            <span>تنبيهات الصلاحية وحماية السيولة من الهالك</span>
          </h3>

          {summary.expiredBatches.length === 0 && summary.expiringSoonBatches.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              لا توجد تشغيلات منتهية أو قريبة الانتهاء خلال 90 يوماً.
            </p>
          ) : (
            <div className="space-y-2">
              {summary.expiredBatches.map((b) => (
                <div
                  key={b.batchId}
                  className="p-2.5 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-extrabold text-red-950">
                      ⛔ {b.productName} (تشغيلة {b.batchNumber})
                    </div>
                    <div className="text-red-800">
                      منتهي الصلاحية منذ {Math.abs(b.daysRemaining)} يوم — تم حظر بيعه تلقائياً على الكاشير
                    </div>
                  </div>
                  <span className="font-black text-red-900 shrink-0">{b.equivalentBoxes} علبة</span>
                </div>
              ))}

              {summary.expiringSoonBatches.map((b) => (
                <div
                  key={b.batchId}
                  className="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-extrabold text-amber-950">
                      ⚠️ {b.productName} (تشغيلة {b.batchNumber})
                    </div>
                    <div className="text-amber-900">
                      ينتهي خلال <strong>{b.daysRemaining} يوم</strong> ({b.expiryDate}) — يُصرف أولاً بقاعدة FEFO
                    </div>
                  </div>
                  <span className="font-black text-amber-950 shrink-0">{b.equivalentBoxes} علبة</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
