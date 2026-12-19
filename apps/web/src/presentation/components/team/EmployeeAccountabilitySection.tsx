import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Lock, Users } from 'lucide-react';
import {
  computeEmployeeAccountabilityReport,
  getPaymentMethodLabel,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasAnyPermission,
  hasPermission,
  type PaymentMethod,
} from '@pharma/shared-domain';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';

interface EmployeeAccountabilitySectionProps {
  selectedMemberId: string;
  onSelectMemberId: (id: string) => void;
}

type PeriodPreset = 'TODAY' | '7D' | '30D' | 'ALL';

const METHODS: PaymentMethod[] = ['CASH', 'INSTAPAY', 'WALLET', 'CARD'];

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

  const filteredMemberSales = useMemo(() => {
    if (!selectedMemberId) return [];
    return sales
      .filter((s) => {
        if (s.createdByUserId !== selectedMemberId) return false;
        if (fromDateIso && s.createdAt.slice(0, 10) < fromDateIso) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 25);
  }, [sales, selectedMemberId, fromDateIso]);

  if (!canView) return null;

  const displayedEmployees = selectedMemberId
    ? report.employees.filter((e) => e.userId === selectedMemberId)
    : report.employees;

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

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-800 border border-slate-700 p-0.5 rounded-lg text-[11px] font-extrabold">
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
      </div>
      <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <p className="text-xs text-ps-muted font-semibold">
            {t(
              locale,
              'يعرض مبيعات كل موظف (بمن فيهم الموقوفون أو المزالون حفاظاً على التاريخ) وتوزيع طرق الدفع',
              'Shows every employee’s sales (including suspended/archived) and payment method breakdown'
            )}
          </p>
          <select
            value={selectedMemberId}
            onChange={(e) => onSelectMemberId(e.target.value)}
            className="ps-select text-xs min-h-[38px] py-1.5 sm:w-52 shrink-0"
          >
            <option value="">{t(locale, 'كل الموظفين', 'All employees')}</option>
            {report.employees.map((e) => (
              <option key={e.userId} value={e.userId}>
                {e.userName} {e.status !== 'ACTIVE' ? `(${e.status})` : ''}
              </option>
            ))}
          </select>
        </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs ps-num">
        <div className="p-3 rounded-xl bg-ps-recessed border border-ps-border">
          <div className="text-[11px] text-ps-muted font-bold">
            {t(locale, 'إجمالي المبيعات المكتملة', 'Completed Sales')}
          </div>
          <div className="text-lg font-black text-ps-navy mt-0.5">
            {report.totals.completedSalesTotal} ج.م
          </div>
          <div className="text-[10px] text-slate-500 font-semibold">
            {report.totals.completedSalesCount} {t(locale, 'فاتورة', 'invoices')}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-ps-recessed border border-ps-border">
          <div className="text-[11px] text-ps-muted font-bold">
            {t(locale, 'المرتجعات والملغاة', 'Returned & Voided')}
          </div>
          <div className="text-lg font-black text-amber-700 mt-0.5">
            {report.totals.returnedSalesTotal + report.totals.voidedSalesTotal} ج.م
          </div>
          <div className="text-[10px] text-slate-500 font-semibold">
            {report.totals.returnedSalesCount} {t(locale, 'مرتجع', 'ret')} •{' '}
            {report.totals.voidedSalesCount} {t(locale, 'ملغاة', 'void')}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-ps-recessed border border-ps-border">
          <div className="text-[11px] text-ps-muted font-bold">
            {t(locale, 'صافي الربح للفترة', 'Net Profit')}
          </div>
          {canSeeProfit ? (
            <div className="text-lg font-black text-emerald-700 mt-0.5">
              {report.totals.completedNetProfit} ج.م
            </div>
          ) : (
            <div className="text-xs font-bold text-slate-500 mt-1.5 inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" />
              <span>{t(locale, 'محجوب', 'Restricted')}</span>
            </div>
          )}
        </div>

        <div className="p-3 rounded-xl bg-ps-recessed border border-ps-border">
          <div className="text-[11px] text-ps-muted font-bold">
            {t(locale, 'توزيع طرق الدفع', 'Payment Breakdown')}
          </div>
          {canSeePayments ? (
            <div className="flex flex-wrap gap-1 mt-1">
              {METHODS.map((m) => (
                <span
                  key={m}
                  className="px-1.5 py-0.5 rounded bg-white border border-ps-border text-[10px] font-bold"
                >
                  {getPaymentMethodLabel(m, locale)}: {report.totals.paymentBreakdown[m]}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-xs font-bold text-slate-500 mt-1.5 inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" />
              <span>{t(locale, 'محجوب', 'Restricted')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Per-Employee Breakdown Cards */}
      <div className="space-y-2.5">
        {displayedEmployees.map((emp) => (
          <div
            key={emp.userId}
            className="p-3.5 rounded-xl border border-ps-border bg-white space-y-2 text-xs"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-100 text-ps-navy flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-ps-navy truncate">{emp.userName}</div>
                  <div className="text-[11px] text-ps-muted font-semibold">
                    {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                    {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                    {emp.isHistoricalOnly ? t(locale, ' • سجل تاريخي', ' • Historical') : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 ps-num">
                <div className="text-center">
                  <div className="text-[10px] text-ps-muted font-bold">
                    {t(locale, 'مبيعات مكتملة', 'Completed')}
                  </div>
                  <div className="font-black text-brand-800">
                    {emp.completedSalesTotal} ج ({emp.completedSalesCount})
                  </div>
                </div>
                {canSeeProfit && (
                  <div className="text-center">
                    <div className="text-[10px] text-ps-muted font-bold">
                      {t(locale, 'الربح', 'Profit')}
                    </div>
                    <div className="font-black text-emerald-700">{emp.completedNetProfit} ج</div>
                  </div>
                )}
                <div className="text-center">
                  <div className="text-[10px] text-ps-muted font-bold">
                    {t(locale, 'مرتجع / ملغاة', 'Ret / Void')}
                  </div>
                  <div className="font-bold text-amber-800">
                    {emp.returnedSalesCount} / {emp.voidedSalesCount}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-[10px] text-ps-muted font-bold">
                    {t(locale, 'مشتريات / جرد', 'Purch / Adj')}
                  </div>
                  <div className="font-bold text-slate-700">
                    {emp.purchasesCount} / {emp.stockAdjustmentsCount}
                  </div>
                </div>
              </div>
            </div>

            {canSeePayments && (
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 ps-num">
                {METHODS.map((m) => (
                  <span
                    key={`${emp.userId}-${m}`}
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                      emp.paymentBreakdown[m] > 0
                        ? 'bg-brand-50 text-brand-900 border-brand-200'
                        : 'bg-slate-50 text-slate-400 border-slate-100'
                    }`}
                  >
                    {getPaymentMethodLabel(m, locale)}: {emp.paymentBreakdown[m]} ج.م
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Selected Employee Individual Sales Drill-down */}
      {selectedMemberId && (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="text-xs font-extrabold text-ps-navy">
            {t(locale, 'فواتير الموظف المحدد', 'Selected Employee Sales')} ({filteredMemberSales.length})
          </div>
          {filteredMemberSales.length === 0 ? (
            <p className="text-xs text-ps-muted font-semibold py-2">
              {t(locale, 'لا توجد مبيعات في هذه الفترة.', 'No sales in this period.')}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {filteredMemberSales.map((s) => (
                <div
                  key={s.id}
                  className="py-2 flex items-center justify-between gap-2 flex-wrap text-xs ps-num"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="ps-stamp font-bold">
                      {s.receiptNumber}
                    </span>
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
                          className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-100 text-[10px] font-bold"
                        >
                          {getPaymentMethodLabel(p.method, locale)}: {p.amount}
                        </span>
                      ))}
                    <span className="font-black text-ps-navy">{s.totalAmount} ج.م</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
    </div>
  );
};
