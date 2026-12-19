import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpLeft,
  Ban,
  Banknote,
  CheckCircle2,
  Lock,
  PackageSearch,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  computeDailyOwnerSummary,
  computeEmployeeAccountabilityReport,
  getPaymentMethodLabel,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasPermission,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';

export const DashboardPage: React.FC = () => {
  const { activePharmacy, activeUser, pharmacyUsers, setActiveTab, locale } = useApp();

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

  const sales =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const suppliers =
    useLiveQuery(async () => {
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

  const canSeeProfit = activeUser ? hasPermission(activeUser, 'VIEW_PROFIT_NUMBERS') : false;
  const canSeePayments = activeUser ? hasPermission(activeUser, 'VIEW_PAYMENT_BREAKDOWN') : false;
  const canSeeEmployeePerf = activeUser
    ? hasPermission(activeUser, 'VIEW_EMPLOYEE_PERFORMANCE')
    : false;

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const teamToday = useMemo(() => {
    if (!canSeeEmployeePerf) return null;
    return computeEmployeeAccountabilityReport({
      users: pharmacyUsers,
      sales,
      purchases: [],
      adjustments: [],
      auditLogs: [],
      fromDateIso: todayIso,
      toDateIso: todayIso,
    });
  }, [canSeeEmployeePerf, pharmacyUsers, sales, todayIso]);

  void summary.todayPaymentBreakdown;

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="space-y-1">
        <h2 className="font-extrabold text-lg sm:text-xl text-ps-navy">
          ملخص الصيدلية اليومي
        </h2>
        <p className="text-xs text-ps-muted font-semibold leading-relaxed">
          إجابات فورية عن الأسئلة الأربعة اليومية لمالك الصيدلية بناءً على التكلفة الفعلية بعد البونص والخصم
        </p>
      </div>

      {/* The 4 Daily Questions Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Q1: كم بعت اليوم؟ */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-600">كم بعت اليوم؟</span>
            <div className="w-8 h-8 rounded-lg bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
          </div>

          <div className="ps-num">
            <div className="text-2xl font-black text-ps-navy leading-tight">
              {summary.todaySalesTotal}{' '}
              <span className="text-xs font-extrabold text-slate-500">ج.م</span>
            </div>
            <div className="text-[11px] text-slate-600 font-semibold mt-1.5 leading-relaxed">
              {summary.todayInvoicesCount} {t(locale, 'فاتورة', 'invoices')}
              {canSeePayments && (
                <>
                  {' '}• {getPaymentMethodLabel('CASH', locale)}: {summary.todayPaymentBreakdown.CASH} |{' '}
                  {getPaymentMethodLabel('INSTAPAY', locale)}: {summary.todayPaymentBreakdown.INSTAPAY} |{' '}
                  {t(locale, 'محافظ/فيزا', 'Wallet/Card')}:{' '}
                  {summary.todayPaymentBreakdown.WALLET + summary.todayPaymentBreakdown.CARD}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Q2: كم ربحت صافي فعلاً؟ (Protected by Owner Permission) */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-600">كم ربحت صافي فعلاً؟</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>

          {canSeeProfit ? (
            <div className="ps-num">
              <div className="text-2xl font-black text-emerald-700 leading-tight">
                {summary.todayNetProfit}{' '}
                <span className="text-xs font-extrabold text-emerald-800/80">ج.م</span>
              </div>
              <div className="text-[11px] text-slate-600 font-semibold mt-1.5">
                هامش الربح الحقيقي بعد البونص:{' '}
                <strong className="text-ps-navy font-extrabold">
                  {summary.todayProfitMarginPct}%
                </strong>
              </div>
            </div>
          ) : (
            <div className="py-2 px-3 rounded-xl bg-ps-recessed border border-ps-border flex items-center gap-2 text-xs font-bold text-slate-500">
              <Lock className="w-4 h-4 shrink-0 text-slate-400" />
              <span>محجوب (يظهر لمالك الصيدلية فقط)</span>
            </div>
          )}
        </div>

        {/* Q3: نواقص وصلاحيات حرجة */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-600">نواقص وصلاحيات حرجة</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline gap-4 ps-num">
              <div>
                <span className="text-2xl font-black text-amber-700">
                  {summary.lowStockItems.length}
                </span>
                <span className="text-xs font-extrabold text-slate-600 mr-1">نواقص</span>
              </div>
              <div>
                <span className="text-2xl font-black text-red-600">
                  {summary.expiringSoonBatches.length + summary.expiredBatches.length}
                </span>
                <span className="text-xs font-extrabold text-slate-600 mr-1">صلاحية</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className="text-xs font-extrabold text-brand-700 hover:text-brand-900 inline-flex items-center gap-1 transition-colors"
            >
              <span>مراجعة الأصناف في المخزن</span>
              <ArrowUpLeft className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Q4: مستحقات الموردين والمخزن */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-600">مستحقات الموردين والمخزن</span>
            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-ps-border text-ps-navy flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
          </div>

          <div className="ps-num">
            <div className="text-2xl font-black text-ps-navy leading-tight">
              {summary.totalSupplierPayables}{' '}
              <span className="text-xs font-extrabold text-slate-500">ج.م للموردين</span>
            </div>
            {canSeeProfit ? (
              <div className="text-[11px] text-slate-600 font-semibold mt-1.5 leading-relaxed">
                تكلفة المخزون الصالح: {summary.totalInventoryCostValue} ج (بسعر البيع:{' '}
                {summary.totalInventoryRetailValue} ج)
              </div>
            ) : (
              <div className="text-[11px] text-ps-muted font-semibold mt-1.5">
                إجمالي المديونيات المستحقة للمخازن
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Today's Team Sales & Payment Accountability Card */}
      {canSeeEmployeePerf && teamToday && (
        <div className="ps-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 flex-wrap">
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-ps-navy">
                {t(locale, 'مبيعات الموظفين اليوم وتوزيع طرق الدفع', "Today's Team Sales & Payment Breakdown")}
              </h3>
              <p className="text-[11px] text-ps-muted font-semibold">
                {t(
                  locale,
                  'متابعة دقيقة لمبيعات كل موظف (نقدي، إنستاباي، فودافون كاش / محافظ، بطاقة)',
                  'Track each employee’s completed sales and payment methods'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="px-3 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-200 text-xs font-extrabold transition-colors shrink-0"
            >
              {t(locale, 'التقرير الكامل والفريق', 'Full Report & Team')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {teamToday.employees.map((emp) => (
              <div
                key={emp.userId}
                className="p-3.5 rounded-xl bg-ps-recessed border border-ps-border space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-ps-navy truncate">{emp.userName}</div>
                    <div className="text-[11px] text-slate-500 font-semibold">
                      {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                      {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                    </div>
                  </div>
                  <div className="text-left ps-num shrink-0">
                    <div className="font-black text-brand-800 text-sm">
                      {emp.completedSalesTotal} ج.م
                    </div>
                    <div className="text-[10px] text-slate-500 font-bold">
                      {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                    </div>
                  </div>
                </div>
                {canSeePayments && (
                  <div className="flex flex-wrap gap-1 pt-1.5 border-t border-slate-200/70 ps-num">
                    {emp.paymentBreakdown.CASH > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-white border border-ps-border text-[10px] font-bold">
                        {t(locale, 'نقدي', 'Cash')}: {emp.paymentBreakdown.CASH}
                      </span>
                    )}
                    {emp.paymentBreakdown.INSTAPAY > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">
                        InstaPay: {emp.paymentBreakdown.INSTAPAY}
                      </span>
                    )}
                    {emp.paymentBreakdown.WALLET > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                        {t(locale, 'محفظة', 'Wallet')}: {emp.paymentBreakdown.WALLET}
                      </span>
                    )}
                    {emp.paymentBreakdown.CARD > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-bold">
                        {t(locale, 'فيزا', 'Card')}: {emp.paymentBreakdown.CARD}
                      </span>
                    )}
                    {emp.completedSalesCount === 0 && (
                      <span className="text-[10px] text-slate-400 font-semibold">
                        {t(locale, 'لا توجد مبيعات اليوم', 'No sales today')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actionable Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Panel 1: What to Order Now (النواقص) */}
        <div className="ps-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <h3 className="font-extrabold text-sm sm:text-base text-ps-navy flex items-center gap-2">
              <PackageSearch className="w-4 h-4 text-brand-700 shrink-0" />
              <span>ماذا يجب شراؤه الآن؟ (تنبيهات النواقص)</span>
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('purchases')}
              className="px-2.5 py-1 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-200 text-xs font-extrabold transition-colors shrink-0"
            >
              + طلب فاتورة
            </button>
          </div>

          {summary.lowStockItems.length === 0 ? (
            <div className="py-6 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                ممتاز! جميع الأصناف فوق حد إعادة الطلب.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.lowStockItems.map((item) => (
                <div
                  key={item.productId}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs ps-num"
                >
                  <div className="min-w-0">
                    <div className="font-extrabold text-ps-navy truncate">{item.productName}</div>
                    <div className="text-ps-muted font-semibold mt-0.5">
                      المتبقي:{' '}
                      <strong className="text-amber-700 font-extrabold">
                        {item.availableBoxes} علبة
                      </strong>{' '}
                      (حد الطلب: {item.reorderLevelBoxes})
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-900 font-extrabold border border-brand-200 shrink-0">
                    مقترح طلب {item.suggestedOrderBoxes} علب
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Panel 2: Expiry Protection (حماية رأس المال من الهالك) */}
        <div className="ps-card p-4 sm:p-5 space-y-3.5">
          <div className="pb-2.5 border-b border-slate-100">
            <h3 className="font-extrabold text-sm sm:text-base text-ps-navy flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-red-600 shrink-0" />
              <span>تنبيهات الصلاحية وحماية السيولة من الهالك</span>
            </h3>
          </div>

          {summary.expiredBatches.length === 0 && summary.expiringSoonBatches.length === 0 ? (
            <div className="py-6 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                لا توجد تشغيلات منتهية أو قريبة الانتهاء خلال 90 يوماً.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {summary.expiredBatches.map((b) => (
                <div
                  key={b.batchId}
                  className="p-3 rounded-xl bg-red-50/80 border border-red-200 flex items-start sm:items-center justify-between gap-2.5 text-xs ps-num"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <Ban className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-extrabold text-red-950">
                        {b.productName} (تشغيلة <span className="ps-code">{b.batchNumber}</span>)
                      </div>
                      <div className="text-red-800 font-semibold mt-0.5 leading-snug">
                        منتهي الصلاحية منذ {Math.abs(b.daysRemaining)} يوم — تم حظر بيعه تلقائياً على الكاشير
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-950 border border-red-200 font-black shrink-0">
                    {b.equivalentBoxes} علبة
                  </span>
                </div>
              ))}

              {summary.expiringSoonBatches.map((b) => (
                <div
                  key={b.batchId}
                  className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 flex items-start sm:items-center justify-between gap-2.5 text-xs ps-num"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-extrabold text-amber-950">
                        {b.productName} (تشغيلة <span className="ps-code">{b.batchNumber}</span>)
                      </div>
                      <div className="text-amber-900 font-semibold mt-0.5 leading-snug">
                        ينتهي خلال <strong>{b.daysRemaining} يوم</strong> (
                        <span className="ps-code">{b.expiryDate}</span>) — يُصرف أولاً بقاعدة FEFO
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 font-black shrink-0">
                    {b.equivalentBoxes} علبة
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
