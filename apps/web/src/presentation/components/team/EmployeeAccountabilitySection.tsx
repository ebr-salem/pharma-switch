import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Lock, Users, X } from 'lucide-react';
import {
  computeEmployeeAccountabilityReport,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasAnyPermission,
  hasPermission,
  type PaymentMethod,
} from '@pharma/shared-domain';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { formatMoney, t, type Locale } from '../../i18n/teamTranslations';

interface EmployeeAccountabilitySectionProps {
  selectedMemberId: string;
  onSelectMemberId: (id: string) => void;
}

type PeriodPreset = 'TODAY' | '7D' | '30D' | 'ALL';

const METHODS: PaymentMethod[] = ['CASH', 'INSTAPAY', 'WALLET', 'CARD'];

function shortPaymentLabel(method: PaymentMethod, locale: Locale): React.ReactNode {
  switch (method) {
    case 'CASH':
      return t(locale, 'نقدي', 'Cash');
    case 'INSTAPAY':
      return <span dir="ltr" className="inline-block">InstaPay</span>;
    case 'WALLET':
      return t(locale, 'محفظة', 'Wallet');
    case 'CARD':
      return t(locale, 'بطاقة / فيزا', 'Card');
  }
}

export const EmployeeAccountabilitySection: React.FC<EmployeeAccountabilitySectionProps> = ({
  selectedMemberId,
  onSelectMemberId,
}) => {
  const { activePharmacy, activeUser, pharmacyUsers, locale } = useApp();
  const [period, setPeriod] = useState<PeriodPreset>('30D');

  const canView = activeUser
    ? hasAnyPermission(activeUser, ['VIEW_EMPLOYEE_PERFORMANCE', 'SALES_VIEW_ALL'])
    : false;
  const canSeeProfit = activeUser ? hasPermission(activeUser, 'VIEW_PROFIT_NUMBERS') : false;
  const canSeePayments = activeUser ? hasPermission(activeUser, 'VIEW_PAYMENT_BREAKDOWN') : false;

  const sales =
    useLiveQuery(async () => {
      if (!activePharmacy || !canView) return [];
      return localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canView]) ?? [];

  const purchases =
    useLiveQuery(async () => {
      if (!activePharmacy || !canView) return [];
      return localDb.purchases.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canView]) ?? [];

  const adjustments =
    useLiveQuery(async () => {
      if (!activePharmacy || !canView) return [];
      return localDb.adjustments.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canView]) ?? [];

  const auditLogs =
    useLiveQuery(async () => {
      if (!activePharmacy || !canView) return [];
      return localDb.auditLogs.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canView]) ?? [];

  const fromDateIso = useMemo(() => {
    const now = new Date();
    if (period === 'ALL') return undefined;
    if (period === 'TODAY') return now.toISOString().slice(0, 10);
    const days = period === '7D' ? 6 : 29;
    const d = new Date(now.getTime() - days * 86_400_000);
    return d.toISOString().slice(0, 10);
  }, [period]);

  const report = useMemo(
    () =>
      computeEmployeeAccountabilityReport({
        users: pharmacyUsers,
        sales,
        purchases,
        adjustments,
        auditLogs,
        fromDateIso,
      }),
    [pharmacyUsers, sales, purchases, adjustments, auditLogs, fromDateIso]
  );

  const selectedEmployee =
    selectedMemberId && selectedMemberId !== 'system'
      ? report.employees.find((e) => e.userId === selectedMemberId) ?? null
      : null;

  const activeMetrics = selectedEmployee ?? report.totals;

  const filteredMemberSales = useMemo(() => {
    if (!selectedEmployee) return [];
    return sales
      .filter((s) => {
        if (s.createdByUserId !== selectedEmployee.userId) return false;
        if (fromDateIso && s.createdAt.slice(0, 10) < fromDateIso) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 25);
  }, [sales, selectedEmployee, fromDateIso]);

  if (!canView) return null;

  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const returnsAndVoidsTotal = activeMetrics.returnedSalesTotal + activeMetrics.voidedSalesTotal;

  return (
    <div className="ps-card overflow-hidden">
      <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-brand-400 shrink-0" />
          <h3 className="font-extrabold text-sm truncate">
            {t(
              locale,
              'أداء الموظفين والمبيعات وطرق الدفع',
              'Employee Sales & Payment Accountability'
            )}
          </h3>
        </div>

        <div className="inline-flex bg-slate-800 border border-slate-700 p-0.5 rounded-lg text-[11px] font-extrabold shrink-0">
          {(
            [
              { id: 'TODAY', ar: 'اليوم', en: 'Today' },
              { id: '7D', ar: '7 أيام', en: '7D' },
              { id: '30D', ar: '30 يوم', en: '30D' },
              { id: 'ALL', ar: 'الكل', en: 'All' },
            ] as { id: PeriodPreset; ar: string; en: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                period === opt.id ? 'bg-brand-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {locale === 'en' ? opt.en : opt.ar}
            </button>
          ))}
        </div>
      </div>
      <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        {/* Filter Row: scopes ALL summary metrics & lists below */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <p className="text-xs text-ps-muted font-semibold">
            {t(
              locale,
              'يعرض مبيعات كل موظف (بمن فيهم الموقوفون أو المزالون حفاظاً على التاريخ) وتوزيع طرق الدفع',
              'Shows every employee’s sales (including suspended/archived) and payment method breakdown'
            )}
          </p>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label={t(locale, 'تصفية حسب الموظف', 'Filter by employee')}
              value={selectedEmployee ? selectedEmployee.userId : ''}
              onChange={(e) => onSelectMemberId(e.target.value)}
              className="ps-select text-xs min-h-[40px] py-1.5 flex-1 sm:w-52 bg-white"
            >
              <option value="">{t(locale, 'كل الموظفين', 'All employees')}</option>
              {report.employees.map((e) => (
                <option key={e.userId} value={e.userId}>
                  {e.userName} {e.status !== 'ACTIVE' ? `(${e.status})` : ''}
                </option>
              ))}
            </select>

            {selectedEmployee && (
              <button
                type="button"
                onClick={() => onSelectMemberId('')}
                className="min-h-[40px] px-2.5 rounded-lg bg-ps-recessed hover:bg-slate-200 border border-ps-strong text-ps-navy text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                title={t(locale, 'عرض كل الموظفين', 'Show all employees')}
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>{t(locale, 'الكل', 'All')}</span>
              </button>
            )}
          </div>
        </div>

        {/* 3 Headline KPI Summary Cards — dynamically scoped to selectedEmployee OR all employees */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs ps-num">
          <div className="col-span-2 sm:col-span-1 p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
            <div className="text-[11px] text-ps-muted font-bold truncate">
              {selectedEmployee
                ? t(locale, `مبيعات: ${selectedEmployee.userName}`, `Sales: ${selectedEmployee.userName}`)
                : t(locale, 'إجمالي المبيعات المكتملة', 'Total Completed Sales')}
            </div>
            <div className="text-xl font-black text-ps-navy mt-1 leading-tight">
              {formatMoney(activeMetrics.completedSalesTotal, locale)}{' '}
              <span className="text-xs font-extrabold text-ps-muted">{currencyLabel}</span>
            </div>
            <div className="text-[11px] text-ps-muted font-semibold mt-1">
              {activeMetrics.completedSalesCount} {t(locale, 'فاتورة', 'invoices')}
              {selectedEmployee && report.employees.length > 1 && (
                <span>
                  {' '}
                  •{' '}
                  {t(
                    locale,
                    `من إجمالي ${formatMoney(report.totals.completedSalesTotal, locale)} ${currencyLabel}`,
                    `of ${formatMoney(report.totals.completedSalesTotal, locale)} ${currencyLabel}`
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
            <div className="text-[11px] text-ps-muted font-bold">
              {t(locale, 'المرتجعات والملغاة', 'Returned & Voided')}
            </div>
            <div className="text-xl font-black text-amber-800 mt-1 leading-tight">
              {formatMoney(returnsAndVoidsTotal, locale)}{' '}
              <span className="text-xs font-extrabold text-amber-700">{currencyLabel}</span>
            </div>
            <div className="text-[11px] text-ps-muted font-semibold mt-1">
              {activeMetrics.returnedSalesCount} {t(locale, 'مرتجع', 'ret')} •{' '}
              {activeMetrics.voidedSalesCount} {t(locale, 'ملغاة', 'void')}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
            <div className="text-[11px] text-ps-muted font-bold">
              {t(locale, 'صافي الربح للفترة', 'Net Profit')}
            </div>
            {canSeeProfit ? (
              <div className="text-xl font-black text-emerald-800 mt-1 leading-tight">
                {formatMoney(activeMetrics.completedNetProfit, locale)}{' '}
                <span className="text-xs font-extrabold text-emerald-700">{currencyLabel}</span>
              </div>
            ) : (
              <div className="text-xs font-bold text-ps-muted mt-2 inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{t(locale, 'محجوب', 'Restricted')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Dedicated Full-Width 4-Cell Payment Breakdown Strip (zero broken RTL wrapping) */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-extrabold text-ps-muted">
            {selectedEmployee
              ? t(locale, `توزيع طرق الدفع — ${selectedEmployee.userName}`, `Payment Breakdown — ${selectedEmployee.userName}`)
              : t(locale, 'توزيع طرق الدفع (كل الموظفين)', 'Payment Breakdown (All Employees)')}
          </div>
          {canSeePayments ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs ps-num">
              {METHODS.map((m) => {
                const amount = activeMetrics.paymentBreakdown[m];
                const hasValue = amount > 0;
                return (
                  <div
                    key={m}
                    className={`px-3 py-2 rounded-lg border flex flex-col gap-0.5 ${
                      hasValue
                        ? 'bg-brand-50/70 border-brand-200 text-ps-navy'
                        : 'bg-ps-recessed border-ps-border text-ps-muted'
                    }`}
                  >
                    <span className="text-[11px] font-bold whitespace-nowrap truncate">
                      {shortPaymentLabel(m, locale)}
                    </span>
                    <span
                      className={`text-sm font-black whitespace-nowrap ${
                        hasValue ? 'text-brand-800' : 'text-ps-muted'
                      }`}
                    >
                      {formatMoney(amount, locale)}{' '}
                      <span className="text-[10px] font-bold">{currencyLabel}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="px-3 py-2.5 rounded-lg bg-ps-recessed border border-ps-border text-xs font-bold text-ps-muted inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{t(locale, 'محجوب حسب صلاحياتك', 'Restricted by your permissions')}</span>
            </div>
          )}
        </div>

        {/* Lower Section: Either Per-Employee Comparison Rows (All) OR Selected Employee Ops + Invoices (Filtered) */}
        {!selectedEmployee ? (
          <div className="border border-ps-border rounded-lg overflow-hidden divide-y divide-ps-border">
            {report.employees.map((emp) => (
              <div
                key={emp.userId}
                className="px-3.5 py-3 bg-white hover:bg-ps-recessed/70 transition-colors space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-ps-recessed border border-ps-border text-ps-navy flex items-center justify-center shrink-0">
                      <Users className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-extrabold text-ps-navy truncate">{emp.userName}</div>
                      <div className="text-[11px] text-ps-muted font-semibold">
                        {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                        {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                        {emp.isHistoricalOnly ? t(locale, ' • سجل تاريخي', ' • Historical') : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 ps-num ms-auto">
                    <div className="text-end">
                      <div className="font-black text-brand-800">
                        {formatMoney(emp.completedSalesTotal, locale)} {currencyLabel}
                      </div>
                      <div className="text-[10px] text-ps-muted font-bold">
                        {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                        {canSeeProfit
                          ? ` • ${t(locale, 'ربح', 'profit')}: ${formatMoney(emp.completedNetProfit, locale)}`
                          : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectMemberId(emp.userId)}
                      className="min-h-[34px] px-2.5 py-1 rounded-md bg-white hover:bg-brand-600 hover:text-white hover:border-brand-600 border border-ps-strong text-ps-navy text-[11px] font-extrabold transition-colors shrink-0"
                    >
                      {t(locale, 'عرض الفواتير', 'Invoices')}
                    </button>
                  </div>
                </div>

                {canSeePayments && emp.completedSalesCount > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-ps-muted ps-num">
                    {METHODS.filter((m) => emp.paymentBreakdown[m] > 0).map((m) => (
                      <span key={`${emp.userId}-${m}`} className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span>{shortPaymentLabel(m, locale)}:</span>
                        <strong className="text-ps-navy font-extrabold">
                          {formatMoney(emp.paymentBreakdown[m], locale)} {currencyLabel}
                        </strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="border-t border-ps-border pt-3.5 space-y-3">
            {/* Compact Selected Employee Role & Operations Line (zero duplication of top KPIs) */}
            <div className="px-3.5 py-2.5 rounded-lg bg-ps-recessed border border-ps-border flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-brand-700 shrink-0" />
                <span className="font-extrabold text-ps-navy truncate">{selectedEmployee.userName}</span>
                <span className="text-[11px] text-ps-muted font-semibold">
                  {locale === 'en'
                    ? getRoleLabelEnglish(selectedEmployee.role)
                    : getRoleLabelArabic(selectedEmployee.role)}
                  {selectedEmployee.status !== 'ACTIVE' ? ` • ${selectedEmployee.status}` : ''}
                  {selectedEmployee.isHistoricalOnly
                    ? t(locale, ' • سجل تاريخي', ' • Historical')
                    : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-ps-muted ps-num">
                <span>
                  {t(locale, 'فواتير مشتريات:', 'Purchases:')}{' '}
                  <strong className="text-ps-navy">{selectedEmployee.purchasesCount}</strong>
                </span>
                <span>
                  {t(locale, 'عمليات جرد:', 'Stocktakes:')}{' '}
                  <strong className="text-ps-navy">{selectedEmployee.stockAdjustmentsCount}</strong>
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-extrabold text-ps-navy ps-num">
                {t(
                  locale,
                  `فواتير ${selectedEmployee.userName} (${filteredMemberSales.length})`,
                  `${selectedEmployee.userName} Invoices (${filteredMemberSales.length})`
                )}
              </div>

              {filteredMemberSales.length === 0 ? (
                <p className="text-xs text-ps-muted font-semibold py-2">
                  {t(locale, 'لا توجد مبيعات في هذه الفترة.', 'No sales in this period.')}
                </p>
              ) : (
                <div className="divide-y divide-ps-border border border-ps-border rounded-lg overflow-hidden max-h-64 overflow-y-auto bg-white">
                  {filteredMemberSales.map((s) => (
                    <div
                      key={s.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs ps-num"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="ps-stamp font-bold">{s.receiptNumber}</span>
                        <span className="text-[11px] text-ps-muted">
                          {new Date(s.createdAt).toLocaleString(locale === 'en' ? 'en-US' : 'ar-EG', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {s.status !== 'COMPLETED' && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-900 text-[10px] font-extrabold">
                            {s.status}
                            {s.statusChangedByUserName ? ` • ${s.statusChangedByUserName}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {canSeePayments &&
                          (s.payments ?? []).map((p, i) => (
                            <span
                              key={`${s.id}-p-${i}`}
                              className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <span>{shortPaymentLabel(p.method, locale)}:</span>
                              <span>{formatMoney(p.amount, locale)}</span>
                            </span>
                          ))}
                        <span className="font-black text-ps-navy">
                          {formatMoney(s.totalAmount, locale)} {currencyLabel}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
