import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, Eye, Lock, Users, X } from 'lucide-react';
import {
  computeEmployeeAccountabilityReport,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasAnyPermission,
  hasPermission,
  type PaymentMethod,
  type SaleInvoice,
} from '@pharma/shared-domain';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { BidiText } from '../BidiText';
import { SaleInvoiceDetailsModal } from '../InvoiceDetailsModal';
import { formatMoney, t, type Locale } from '../../i18n/teamTranslations';
import { focusAndHighlightElement } from '../../utils/sectionJump';

interface EmployeeAccountabilitySectionProps {
  selectedMemberId: string;
  onSelectMemberId: (id: string) => void;
  focusSignal?: { memberId: string; nonce: number } | null;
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
  focusSignal,
}) => {
  const { activePharmacy, activeUser, pharmacyUsers, locale } = useApp();
  const [period, setPeriod] = useState<PeriodPreset>('30D');
  const [selectedSale, setSelectedSale] = useState<SaleInvoice | null>(null);
  const [invoicesLimit, setInvoicesLimit] = useState<number>(25);
  const employeeBreakdownRef = useRef<HTMLDivElement | null>(null);
  const selectedInvoicesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setInvoicesLimit(25);
  }, [selectedMemberId, period]);

  useEffect(() => {
    if (!focusSignal) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        focusAndHighlightElement(employeeBreakdownRef.current);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [focusSignal?.nonce]);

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

  const displayedEmployees = selectedEmployee ? [selectedEmployee] : report.employees;

  const filteredPeriodSales = useMemo(() => {
    return sales
      .filter((s) => {
        if (selectedEmployee && s.createdByUserId !== selectedEmployee.userId) return false;
        if (fromDateIso && s.createdAt.slice(0, 10) < fromDateIso) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [sales, selectedEmployee, fromDateIso]);

  const visiblePeriodSales = useMemo(
    () => filteredPeriodSales.slice(0, invoicesLimit),
    [filteredPeriodSales, invoicesLimit]
  );

  if (!canView) return null;

  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const totalReturnsAndVoids =
    report.totals.returnedSalesTotal + report.totals.voidedSalesTotal;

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

        <div
          role="group"
          aria-label={t(locale, 'الفترة الزمنية للتقرير', 'Report time range')}
          className="inline-flex bg-slate-800 border border-slate-700 p-0.5 rounded-lg text-[11px] font-extrabold shrink-0"
        >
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
              aria-pressed={period === opt.id}
              onClick={() => setPeriod(opt.id)}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                period === opt.id
                  ? 'bg-brand-600 text-white shadow-sm ring-1 ring-brand-400/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              {locale === 'en' ? opt.en : opt.ar}
            </button>
          ))}
        </div>
      </div>
      <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        <p className="text-xs text-ps-muted font-semibold">
          {t(
            locale,
            'ملخص الصيدلية بالكامل للفترة المختارة، ويليه تفصيل كل موظف وفواتيره (بمن فيهم الموقوفون أو المزالون حفاظاً على التاريخ).',
            'Full pharmacy totals for the selected period, followed by per-employee breakdown and invoices (including suspended/archived members).'
          )}
        </p>

        {/* Period Totals Summary (always report.totals for the selected date period) */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs ps-num">
            <div className="col-span-2 sm:col-span-1 p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
              <div className="text-[11px] text-ps-muted font-bold truncate">
                {t(locale, 'إجمالي المبيعات المكتملة', 'Total Completed Sales')}
              </div>
              <div className="text-xl font-black text-ps-navy mt-1 leading-tight">
                {formatMoney(report.totals.completedSalesTotal, locale)}{' '}
                <span className="text-xs font-extrabold text-ps-muted">{currencyLabel}</span>
              </div>
              <div className="text-[11px] text-ps-muted font-semibold mt-1">
                {report.totals.completedSalesCount} {t(locale, 'فاتورة', 'invoices')}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
              <div className="text-[11px] text-ps-muted font-bold">
                {t(locale, 'المرتجعات والملغاة', 'Returned & Voided')}
              </div>
              <div className="text-xl font-black text-amber-800 mt-1 leading-tight">
                {formatMoney(totalReturnsAndVoids, locale)}{' '}
                <span className="text-xs font-extrabold text-amber-700">{currencyLabel}</span>
              </div>
              <div className="text-[11px] text-ps-muted font-semibold mt-1">
                {report.totals.returnedSalesCount} {t(locale, 'مرتجع', 'ret')} •{' '}
                {report.totals.voidedSalesCount} {t(locale, 'ملغاة', 'void')}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-ps-recessed border border-ps-border">
              <div className="text-[11px] text-ps-muted font-bold">
                {t(locale, 'صافي الربح للفترة', 'Net Profit')}
              </div>
              {canSeeProfit ? (
                <div className="text-xl font-black text-emerald-800 mt-1 leading-tight">
                  {formatMoney(report.totals.completedNetProfit, locale)}{' '}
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

          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold text-ps-muted">
              {t(locale, 'توزيع طرق الدفع (كل الموظفين)', 'Payment Breakdown (All Employees)')}
            </div>
            {canSeePayments ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs ps-num">
                {METHODS.map((m) => {
                  const amount = report.totals.paymentBreakdown[m];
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
                        <span className="text-[11px] font-bold">{currencyLabel}</span>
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
        </div>

        {/* Employee Breakdown & Invoices Section — filter sits directly above what it filters */}
        <div
          ref={employeeBreakdownRef}
          data-testid="employee-breakdown-section"
          className="border-t border-ps-border pt-4 pb-2 px-2 -mx-2 rounded-xl space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h4 className="font-extrabold text-sm text-ps-navy">
              {t(locale, 'تفصيل الموظفين والفواتير', 'Employees & Invoices')}
            </h4>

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

          {/* Filtered Employee Card(s) */}
          <div className="border border-ps-border rounded-lg overflow-hidden divide-y divide-ps-border">
            {displayedEmployees.map((emp) => (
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
                      <div className="text-[11px] text-ps-muted font-bold">
                        {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                        {canSeeProfit
                          ? ` • ${t(locale, 'ربح', 'profit')}: ${formatMoney(emp.completedNetProfit, locale)}`
                          : ''}
                      </div>
                    </div>

                    {!selectedEmployee && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectMemberId(emp.userId);
                          window.requestAnimationFrame(() => {
                            window.requestAnimationFrame(() => {
                              focusAndHighlightElement(selectedInvoicesRef.current);
                            });
                          });
                        }}
                        className="min-h-[34px] px-2 py-1 text-[11px] ps-link shrink-0"
                      >
                        {t(locale, 'عرض الفواتير', 'Invoices')}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-ps-muted ps-num">
                  <span>
                    {t(locale, 'مرتجع / ملغاة:', 'Ret / Void:')}{' '}
                    <strong className="text-amber-800">
                      {emp.returnedSalesCount} / {emp.voidedSalesCount}
                    </strong>
                  </span>
                  <span>
                    {t(locale, 'مشتريات / جرد:', 'Purch / Adj:')}{' '}
                    <strong className="text-ps-navy">
                      {emp.purchasesCount} / {emp.stockAdjustmentsCount}
                    </strong>
                  </span>
                  {canSeePayments &&
                    METHODS.filter((m) => emp.paymentBreakdown[m] > 0).map((m) => (
                      <span
                        key={`${emp.userId}-${m}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{shortPaymentLabel(m, locale)}:</span>
                        <strong className="text-ps-navy font-extrabold">
                          {formatMoney(emp.paymentBreakdown[m], locale)} {currencyLabel}
                        </strong>
                      </span>
                    ))}
                </div>
              </div>
            ))}
          </div>

          {/* Period / Selected Employee Invoices (always visible) */}
          <div
            ref={selectedInvoicesRef}
            data-testid="employee-invoices-section"
            className="space-y-2 p-2 -mx-2 rounded-xl"
          >
            <div className="text-xs font-extrabold text-ps-navy ps-num flex items-center justify-between gap-2 flex-wrap">
              <span>
                {selectedEmployee
                  ? t(
                      locale,
                      `فواتير ${selectedEmployee.userName} (${filteredPeriodSales.length})`,
                      `${selectedEmployee.userName} Invoices (${filteredPeriodSales.length})`
                    )
                  : t(
                      locale,
                      `فواتير المبيعات للفترة (${filteredPeriodSales.length})`,
                      `Sales Invoices for Period (${filteredPeriodSales.length})`
                    )}
              </span>
              {filteredPeriodSales.length > 0 && (
                <span className="text-[11px] font-semibold text-ps-muted">
                  {t(locale, 'اضغط على أي فاتورة لعرض التفاصيل والمنتجات', 'Click any invoice to view full details')}
                </span>
              )}
            </div>

            {filteredPeriodSales.length === 0 ? (
              <p className="text-xs text-ps-muted font-semibold py-2">
                {t(locale, 'لا توجد مبيعات في هذه الفترة.', 'No sales in this period.')}
              </p>
            ) : (
              <div className="space-y-2">
                <div className="divide-y divide-ps-border border border-ps-border rounded-lg overflow-hidden max-h-80 overflow-y-auto bg-white">
                  {visiblePeriodSales.map((s) => {
                    const itemsList = s.items ?? [];
                    const previewText = itemsList.map((i) => i.productName).join(locale === 'en' ? ', ' : ' ، ');
                    return (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedSale(s)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedSale(s);
                          }
                        }}
                        className="px-3.5 py-2.5 flex flex-col gap-1.5 text-xs ps-num hover:bg-ps-recessed/70 transition-colors cursor-pointer focus-visible:outline-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                            <span className="ps-stamp font-bold">{s.receiptNumber}</span>
                            <span className="text-[11px] text-ps-muted">
                              {new Date(s.createdAt).toLocaleString(locale === 'en' ? 'en-US' : 'ar-EG', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {!selectedEmployee && (
                              <span className="text-[11px] font-bold text-slate-700 truncate max-w-[140px]">
                                • <BidiText text={s.createdByUserName} />
                              </span>
                            )}
                            {s.status !== 'COMPLETED' && (
                              <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-900 text-[11px] font-extrabold">
                                {s.status}
                                {s.statusChangedByUserName ? ` • ${s.statusChangedByUserName}` : ''}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap ms-auto">
                            {canSeePayments &&
                              (s.payments ?? []).map((p, i) => (
                                <span
                                  key={`${s.id}-p-${i}`}
                                  className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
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
                              setSelectedSale(s);
                            }}
                            className="ps-link text-[11px] inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>{t(locale, 'عرض الفاتورة', 'View Invoice')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {filteredPeriodSales.length > invoicesLimit && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setInvoicesLimit((prev) => prev + 25)}
                      className="ps-btn-secondary min-h-[38px] px-4 py-1.5 text-xs"
                    >
                      {t(
                        locale,
                        `عرض المزيد من الفواتير (${filteredPeriodSales.length - invoicesLimit} متبقية)`,
                        `Show More Invoices (${filteredPeriodSales.length - invoicesLimit} left)`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
    </div>
  );
};
