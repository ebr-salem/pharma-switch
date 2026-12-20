import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpLeft,
  ArrowUpRight,
  Ban,
  Banknote,
  CheckCircle2,
  Eye,
  Lock,
  PackageSearch,
  Receipt,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import {
  computeDailyOwnerSummary,
  computeEmployeeAccountabilityReport,
  getPaymentMethodLabel,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasPermission,
  type SaleInvoice,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { useApp } from '../context/AppContext';
import { BidiText } from '../components/BidiText';
import { SaleInvoiceDetailsModal } from '../components/InvoiceDetailsModal';
import { formatMoney, t } from '../i18n/teamTranslations';

export const DashboardPage: React.FC = () => {
  const { activePharmacy, activeUser, pharmacyUsers, jumpToSection, locale } = useApp();
  const [todayInvoicesOpen, setTodayInvoicesOpen] = useState(false);
  const [todayEmployeeFilter, setTodayEmployeeFilter] = useState<string>('ALL');
  const [selectedSale, setSelectedSale] = useState<SaleInvoice | null>(null);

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
  const todaySales = useMemo(
    () =>
      sales
        .filter((s) => s.createdAt.slice(0, 10) === todayIso)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [sales, todayIso]
  );

  const filteredTodaySales = useMemo(() => {
    if (todayEmployeeFilter === 'ALL') return todaySales;
    return todaySales.filter((s) => s.createdByUserId === todayEmployeeFilter);
  }, [todaySales, todayEmployeeFilter]);

  useEffect(() => {
    if (!todayInvoicesOpen || selectedSale) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setTodayInvoicesOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [todayInvoicesOpen, selectedSale]);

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

  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const currencyShort = t(locale, 'ج', 'EGP');
  const NavArrow = locale === 'en' ? ArrowUpRight : ArrowUpLeft;

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-5">
      {/* Page Header — date stamp aligned cleanly on title baseline */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-extrabold text-lg sm:text-xl text-ps-navy">
            {t(locale, 'ملخص الصيدلية اليومي', 'Daily Pharmacy Summary')}
          </h2>
          <span className="ps-stamp font-bold">{todayIso}</span>
        </div>
        <p className="text-xs text-ps-muted font-semibold leading-relaxed">
          {t(
            locale,
            'إجابات فورية عن الأسئلة الأربعة اليومية لمالك الصيدلية بناءً على التكلفة الفعلية بعد البونص والخصم',
            'Answers to the 4 daily owner questions based on true net cost after bonus boxes & discounts'
          )}
        </p>
      </div>

      {/* The 4 Daily Questions — Clean Coated-Board Cards (zero one-sided top stripes) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Q1: Today's Sales */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ps-muted">
              {t(locale, 'كم بعت اليوم؟', "Today's Sales")}
            </span>
            <div className="w-8 h-8 rounded-lg bg-brand-50 border border-brand-200 text-brand-700 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
          </div>

          <div className="ps-num">
            <div className="text-2xl font-black text-ps-navy leading-tight">
              {formatMoney(summary.todaySalesTotal, locale)}{' '}
              <span className="text-xs font-extrabold text-ps-muted">{currencyLabel}</span>
            </div>
            <div className="text-[11px] text-slate-600 font-semibold mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-relaxed">
              <span>
                {summary.todayInvoicesCount} {t(locale, 'فاتورة', 'inv')}
              </span>
              {canSeePayments && (
                <>
                  <span>•</span>
                  <span dir="ltr" className="inline-block">
                    {t(locale, 'نقدي', 'Cash')}: {formatMoney(summary.todayPaymentBreakdown.CASH, locale)}
                  </span>
                  <span>•</span>
                  <span dir="ltr" className="inline-block">
                    InstaPay: {formatMoney(summary.todayPaymentBreakdown.INSTAPAY, locale)}
                  </span>
                  <span>•</span>
                  <span dir="ltr" className="inline-block">
                    {t(locale, 'أخرى', 'Other')}:{' '}
                    {formatMoney(
                      summary.todayPaymentBreakdown.WALLET + summary.todayPaymentBreakdown.CARD,
                      locale
                    )}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setTodayEmployeeFilter('ALL');
                setTodayInvoicesOpen(true);
              }}
              className="mt-2 text-xs ps-link"
            >
              <span>{t(locale, 'عرض فواتير اليوم', "View today's invoices")}</span>
              <NavArrow className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Q2: Real Net Profit */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ps-muted">
              {t(locale, 'كم ربحت صافي فعلاً؟', 'True Net Profit')}
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>

          {canSeeProfit ? (
            <div className="ps-num">
              <div className="text-2xl font-black text-emerald-800 leading-tight">
                {formatMoney(summary.todayNetProfit, locale)}{' '}
                <span className="text-xs font-extrabold text-emerald-700">{currencyLabel}</span>
              </div>
              <div className="text-[11px] text-slate-600 font-semibold mt-1.5">
                {t(locale, 'هامش الربح الحقيقي بعد البونص:', 'Real margin after bonus:')}{' '}
                <strong dir="ltr" className="inline-block text-ps-navy font-extrabold ps-num">
                  {formatMoney(summary.todayProfitMarginPct, locale)}%
                </strong>
              </div>
            </div>
          ) : (
            <div className="py-2 px-3 rounded-lg bg-ps-recessed border border-ps-border flex items-center gap-2 text-xs font-bold text-ps-muted">
              <Lock className="w-4 h-4 shrink-0 text-slate-400" />
              <span>{t(locale, 'محجوب (يظهر لمالك الصيدلية فقط)', 'Owner permission required')}</span>
            </div>
          )}
        </div>

        {/* Q3: Shortages & Critical Expiry */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ps-muted">
              {t(locale, 'نواقص وصلاحيات حرجة', 'Shortages & Expiry')}
            </span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline gap-4 ps-num">
              <div>
                <span className="text-2xl font-black text-amber-800">
                  {summary.lowStockItems.length}
                </span>
                <span className="text-xs font-extrabold text-ps-muted ms-1">
                  {t(locale, 'نواقص', 'low')}
                </span>
              </div>
              <div>
                <span className="text-2xl font-black text-red-700">
                  {summary.expiringSoonBatches.length + summary.expiredBatches.length}
                </span>
                <span className="text-xs font-extrabold text-ps-muted ms-1">
                  {t(locale, 'صلاحية', 'expiry')}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => jumpToSection('inventory', 'inventory-alerts-section')}
              className="text-xs ps-link"
            >
              <span>{t(locale, 'مراجعة الأصناف في المخزن', 'Review in Inventory')}</span>
              <NavArrow className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Q4: Supplier Payables & Inventory Value */}
        <div className="ps-card p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-ps-muted">
              {t(locale, 'مستحقات الموردين والمخزن', 'Payables & Stock Value')}
            </span>
            <div className="w-8 h-8 rounded-lg bg-ps-recessed border border-ps-border text-ps-navy flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
          </div>

          <div className="ps-num">
            <div className="text-2xl font-black text-ps-navy leading-tight">
              {formatMoney(summary.totalSupplierPayables, locale)}{' '}
              <span className="text-xs font-extrabold text-ps-muted">
                {t(locale, 'ج.م للموردين', 'EGP due')}
              </span>
            </div>
            {canSeeProfit ? (
              <div className="text-[11px] text-slate-600 font-semibold mt-1.5 leading-relaxed">
                {t(locale, 'تكلفة المخزون:', 'Stock cost:')}{' '}
                {formatMoney(summary.totalInventoryCostValue, locale)} {currencyShort} (
                {t(locale, 'بيع:', 'retail:')}{' '}
                {formatMoney(summary.totalInventoryRetailValue, locale)} {currencyShort})
              </div>
            ) : (
              <div className="text-[11px] text-ps-muted font-semibold mt-1.5">
                {t(locale, 'إجمالي المديونيات المستحقة للمخازن', 'Total due to suppliers')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Today's Team Sales & Payment Accountability — Flat Hairline Rows */}
      {canSeeEmployeePerf && teamToday && (
        <div className="ps-card overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-extrabold text-sm">
              {t(locale, 'مبيعات الموظفين اليوم وتوزيع طرق الدفع', "Today's Team Sales & Payment Breakdown")}
            </h3>
            <button
              type="button"
              onClick={() => jumpToSection('settings', 'settings-accountability')}
              className="px-3 py-1.5 rounded-md bg-brand-600 hover:bg-brand-500 text-white text-xs font-extrabold transition-colors shrink-0"
            >
              {t(locale, 'التقرير الكامل والفريق', 'Full Report & Team')}
            </button>
          </div>
          <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

          <div className="divide-y divide-ps-border">
            {teamToday.employees.map((emp) => (
              <div
                key={emp.userId}
                className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-ps-recessed/60 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="min-w-0">
                    <div dir="auto" className="font-extrabold text-ps-navy truncate">
                      {emp.userName}
                    </div>
                    <div className="text-[11px] text-ps-muted font-semibold">
                      {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                      {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 ps-num">
                  {canSeePayments && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {emp.paymentBreakdown.CASH > 0 && (
                        <span className="px-2 py-0.5 rounded bg-ps-recessed border border-ps-border text-ps-navy text-[10px] font-bold">
                          {t(locale, 'نقدي', 'Cash')}: {formatMoney(emp.paymentBreakdown.CASH, locale)}
                        </span>
                      )}
                      {emp.paymentBreakdown.INSTAPAY > 0 && (
                        <span
                          dir="ltr"
                          className="px-2 py-0.5 rounded bg-brand-50 border border-brand-200 text-brand-900 text-[10px] font-bold"
                        >
                          InstaPay: {formatMoney(emp.paymentBreakdown.INSTAPAY, locale)}
                        </span>
                      )}
                      {emp.paymentBreakdown.WALLET > 0 && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-950 text-[10px] font-bold">
                          {t(locale, 'محفظة', 'Wallet')}: {formatMoney(emp.paymentBreakdown.WALLET, locale)}
                        </span>
                      )}
                      {emp.paymentBreakdown.CARD > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-200/80 border border-slate-300 text-ps-navy text-[10px] font-bold">
                          {t(locale, 'فيزا', 'Card')}: {formatMoney(emp.paymentBreakdown.CARD, locale)}
                        </span>
                      )}
                      {emp.completedSalesCount === 0 && (
                        <span className="text-[11px] text-ps-muted font-semibold">
                          {t(locale, 'لا توجد مبيعات اليوم', 'No sales today')}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="text-end shrink-0 min-w-[84px]">
                    <div className="font-black text-brand-800 text-sm">
                      {formatMoney(emp.completedSalesTotal, locale)} {currencyLabel}
                    </div>
                    <div className="text-[10px] text-ps-muted font-bold">
                      {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                    </div>
                    {(emp.completedSalesCount > 0 || emp.returnedSalesCount > 0 || emp.voidedSalesCount > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTodayEmployeeFilter(emp.userId);
                          setTodayInvoicesOpen(true);
                        }}
                        className="mt-0.5 text-[11px] ps-link inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3 shrink-0" />
                        <span>{t(locale, 'عرض الفواتير', 'Invoices')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actionable Operational Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Panel 1: Shortages */}
        <div className="ps-card overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3 bg-ps-recessed border-b border-ps-border flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm text-ps-navy flex items-center gap-2">
              <PackageSearch className="w-4 h-4 text-brand-700 shrink-0" />
              <span>{t(locale, 'ماذا يجب شراؤه الآن؟ (النواقص)', 'Restock List (Shortages)')}</span>
            </h3>
            <button
              type="button"
              onClick={() => jumpToSection('purchases', 'purchases-new-invoice')}
              className="px-2.5 py-1 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold transition-colors shrink-0"
            >
              + {t(locale, 'طلب فاتورة', 'Order')}
            </button>
          </div>

          <div className="flex-1 divide-y divide-ps-border">
            {summary.lowStockItems.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                <p className="text-xs font-bold text-ps-muted">
                  {t(locale, 'ممتاز! جميع الأصناف فوق حد إعادة الطلب.', 'All items are above reorder level.')}
                </p>
              </div>
            ) : (
              summary.lowStockItems.map((item) => (
                <div
                  key={item.productId}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2 text-xs ps-num"
                >
                  <div className="min-w-0">
                    <div className="font-extrabold text-ps-navy truncate">
                      <BidiText text={item.productName} />
                    </div>
                    <div className="text-ps-muted font-semibold mt-0.5">
                      {t(locale, 'المتبقي:', 'Remaining:')}{' '}
                      <strong className="text-amber-800 font-extrabold">
                        {item.availableBoxes} {t(locale, 'علبة', 'boxes')}
                      </strong>{' '}
                      ({t(locale, 'حد الطلب:', 'min:')} {item.reorderLevelBoxes})
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-brand-50 text-brand-900 font-extrabold border border-brand-200 shrink-0">
                    {t(locale, `مقترح ${item.suggestedOrderBoxes} علب`, `Order ${item.suggestedOrderBoxes}`)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Panel 2: Expiry Protection — Flat Full-Bleed Hairline Strips */}
        <div className="ps-card overflow-hidden flex flex-col">
          <div className="px-4 sm:px-5 py-3 bg-ps-recessed border-b border-ps-border">
            <h3 className="font-extrabold text-sm text-ps-navy flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-red-700 shrink-0" />
              <span>{t(locale, 'تنبيهات الصلاحية وحماية السيولة من الهالك', 'Expiry Protection Watchlist')}</span>
            </h3>
          </div>

          <div className="flex-1 divide-y divide-ps-border">
            {summary.expiredBatches.length === 0 && summary.expiringSoonBatches.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                <p className="text-xs font-bold text-ps-muted">
                  {t(
                    locale,
                    'لا توجد تشغيلات منتهية أو قريبة الانتهاء خلال 90 يوماً.',
                    'No expired or near-expiry batches within 90 days.'
                  )}
                </p>
              </div>
            ) : (
              <>
                {summary.expiredBatches.map((b) => (
                  <div
                    key={b.batchId}
                    className="px-4 sm:px-5 py-3 bg-red-50 flex items-start sm:items-center justify-between gap-2.5 text-xs ps-num"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Ban className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="font-extrabold text-red-950 flex flex-wrap items-center gap-1.5">
                          <BidiText text={b.productName} />
                          <span className="ps-stamp bg-white border-red-300 text-red-900">
                            LOT {b.batchNumber}
                          </span>
                        </div>
                        <div className="text-red-800 font-semibold leading-snug">
                          {t(
                            locale,
                            `منتهي منذ ${Math.abs(b.daysRemaining)} يوم — محظور البيع تلقائياً`,
                            `Expired ${Math.abs(b.daysRemaining)}d ago — auto-blocked at POS`
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-950 border-2 border-red-700 font-black shrink-0">
                      {b.equivalentBoxes} {t(locale, 'علبة', 'box')}
                    </span>
                  </div>
                ))}

                {summary.expiringSoonBatches.map((b) => (
                  <div
                    key={b.batchId}
                    className="px-4 sm:px-5 py-3 bg-amber-50/75 flex items-start sm:items-center justify-between gap-2.5 text-xs ps-num"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="font-extrabold text-amber-950 flex flex-wrap items-center gap-1.5">
                          <BidiText text={b.productName} />
                          <span className="ps-stamp bg-white border-amber-300 text-amber-950">
                            LOT {b.batchNumber}
                          </span>
                          <span className="ps-stamp bg-white border-amber-300 text-amber-950">
                            EXP {b.expiryDate}
                          </span>
                        </div>
                        <div className="text-amber-900 font-semibold leading-snug">
                          {t(
                            locale,
                            `ينتهي خلال ${b.daysRemaining} يوم — يُصرف أولاً بقاعدة FEFO`,
                            `Expires in ${b.daysRemaining}d — prioritized by FEFO`
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-amber-400 text-ps-dark font-black shrink-0">
                      {b.equivalentBoxes} {t(locale, 'علبة', 'box')}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Today's Sales Invoices List Popup */}
      {todayInvoicesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="today-invoices-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTodayInvoicesOpen(false);
          }}
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-2xl rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[88vh] flex flex-col">
            <div className="bg-ps-dark text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Receipt className="w-4 h-4 text-brand-400 shrink-0" />
                <h3 id="today-invoices-modal-title" className="font-extrabold text-sm truncate">
                  {t(locale, 'فواتير مبيعات اليوم', "Today's Sales Invoices")}
                </h3>
                <span className="ps-stamp-dark font-bold">{todayIso}</span>
              </div>
              <button
                type="button"
                onClick={() => setTodayInvoicesOpen(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full shrink-0" aria-hidden="true" />

            {canSeeEmployeePerf && (
              <div className="px-4 sm:px-5 py-2.5 bg-ps-recessed border-b border-ps-border flex items-center justify-between gap-2 flex-wrap shrink-0">
                <span className="text-xs font-extrabold text-ps-navy ps-num">
                  {filteredTodaySales.length} {t(locale, 'فاتورة', 'invoice(s)')}
                </span>
                <select
                  aria-label={t(locale, 'تصفية حسب الموظف', 'Filter by employee')}
                  value={todayEmployeeFilter}
                  onChange={(e) => setTodayEmployeeFilter(e.target.value)}
                  className="ps-select text-xs min-h-[38px] py-1.5 w-full sm:w-52 bg-white"
                >
                  <option value="ALL">
                    {t(locale, `كل الموظفين (${todaySales.length})`, `All employees (${todaySales.length})`)}
                  </option>
                  {pharmacyUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-ps-border bg-white safe-sheet-bottom sm:pb-0">
              {filteredTodaySales.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <Receipt className="w-6 h-6 text-slate-400 mx-auto" />
                  <p className="text-xs font-bold text-ps-muted">
                    {t(locale, 'لا توجد فواتير مبيعات مسجلة اليوم.', 'No sales invoices recorded today.')}
                  </p>
                </div>
              ) : (
                filteredTodaySales.map((sale) => {
                  const itemsList = sale.items ?? [];
                  const previewText = itemsList
                    .map((i) => i.productName)
                    .join(locale === 'en' ? ', ' : ' ، ');
                  return (
                    <div
                      key={sale.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedSale(sale)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedSale(sale);
                        }
                      }}
                      className="px-4 sm:px-5 py-3 space-y-1.5 text-xs ps-num hover:bg-ps-recessed/70 transition-colors cursor-pointer focus-visible:outline-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="ps-stamp font-bold">{sale.receiptNumber}</span>
                          <span className="text-[11px] text-ps-muted font-semibold">
                            {new Date(sale.createdAt).toLocaleTimeString(
                              locale === 'en' ? 'en-EG' : 'ar-EG',
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </span>
                          <span className="text-[11px] font-bold text-slate-700 truncate max-w-[140px]">
                            • <BidiText text={sale.createdByUserName} />
                          </span>
                          {sale.status !== 'COMPLETED' && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-900 border border-red-300 text-[10px] font-extrabold">
                              {sale.status === 'RETURNED'
                                ? t(locale, 'مرتجع', 'Returned')
                                : t(locale, 'ملغاة', 'Voided')}
                            </span>
                          )}
                        </div>
                        <span className="font-black text-sm text-brand-800">
                          {formatMoney(sale.totalAmount, locale)} {currencyLabel}
                        </span>
                      </div>

                      {canSeePayments && (sale.payments ?? []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {(sale.payments ?? []).map((p, idx) => (
                            <span
                              key={`${sale.id}-dash-pay-${idx}`}
                              className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 text-[10px] font-extrabold"
                            >
                              {getPaymentMethodLabel(p.method, locale)}: {formatMoney(p.amount, locale)}{' '}
                              {currencyLabel}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="text-ps-muted font-semibold truncate min-w-0">
                          <span className="text-ps-navy font-extrabold">
                            {itemsList.length} {t(locale, 'أصناف', 'items')}
                          </span>
                          {previewText ? (
                            <>
                              {' • '}
                              <BidiText text={previewText} />
                            </>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSale(sale);
                          }}
                          className="ps-link text-[11px] inline-flex items-center gap-1 shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>{t(locale, 'عرض الفاتورة', 'View Invoice')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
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
