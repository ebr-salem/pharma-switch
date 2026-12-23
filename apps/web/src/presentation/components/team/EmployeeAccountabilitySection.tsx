import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Eye, Lock, X } from 'lucide-react';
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
import {
  Badge,
  Button,
  EmptyState,
  SectionHeader,
  SegmentedTabs,
  SelectField,
} from '../ui';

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
      return <bdi dir="ltr">InstaPay</bdi>;
    case 'WALLET':
      return t(locale, 'محفظة', 'Wallet');
    case 'CARD':
      return t(locale, 'بطاقة', 'Card');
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
    <section className="space-y-3">
      <SectionHeader
        as="h3"
        title={t(locale, 'أداء الموظفين والمبيعات', 'Employee Sales & Payments')}
        subtitle={t(
          locale,
          'إجماليات الصيدلية للفترة المختارة وتفصيل كل موظف وفواتيره',
          'Period totals followed by per-employee breakdown and invoices'
        )}
        actions={
          <SegmentedTabs<PeriodPreset>
            variant="segmented"
            ariaLabel={t(locale, 'الفترة الزمنية للتقرير', 'Report period')}
            value={period}
            onChange={setPeriod}
            options={[
              { id: 'TODAY', label: t(locale, 'اليوم', 'Today') },
              { id: '7D', label: t(locale, '7 أيام', '7D') },
              { id: '30D', label: t(locale, '30 يوم', '30D') },
              { id: 'ALL', label: t(locale, 'الكل', 'All') },
            ]}
          />
        }
      />

      <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
        {/* Flat 3-Column Period Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-border ps-num">
          <div className="p-4 space-y-0.5">
            <div className="text-xs text-ink-muted">
              {t(locale, 'المبيعات المكتملة', 'Completed Sales')}
            </div>
            <div className="text-xl font-bold text-ink-primary">
              {formatMoney(report.totals.completedSalesTotal, locale)}{' '}
              <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
            </div>
            <div className="text-xs text-ink-muted">
              {report.totals.completedSalesCount} {t(locale, 'فاتورة', 'invoices')}
            </div>
          </div>

          <div className="p-4 space-y-0.5">
            <div className="text-xs text-ink-muted">
              {t(locale, 'المرتجعات والملغاة', 'Returned & Voided')}
            </div>
            <div className="text-xl font-bold text-warning">
              {formatMoney(totalReturnsAndVoids, locale)}{' '}
              <span className="text-xs font-medium text-warning/80">{currencyLabel}</span>
            </div>
            <div className="text-xs text-ink-muted">
              {report.totals.returnedSalesCount} {t(locale, 'مرتجع', 'ret')} •{' '}
              {report.totals.voidedSalesCount} {t(locale, 'ملغاة', 'void')}
            </div>
          </div>

          <div className="p-4 space-y-0.5">
            <div className="text-xs text-ink-muted">
              {t(locale, 'صافي الربح للفترة', 'Net Profit')}
            </div>
            {canSeeProfit ? (
              <div className="text-xl font-bold text-success">
                {formatMoney(report.totals.completedNetProfit, locale)}{' '}
                <span className="text-xs font-medium text-success/80">{currencyLabel}</span>
              </div>
            ) : (
              <div className="pt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t(locale, 'محجوب', 'Restricted')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Inline Payment Breakdown Strip */}
        <div className="px-4 sm:px-5 py-3 bg-subtle/50 border-t border-border flex flex-wrap items-center gap-x-5 gap-y-2 text-xs ps-num">
          <span className="font-medium text-ink-muted">
            {t(locale, 'توزيع طرق الدفع:', 'Payments:')}
          </span>
          {canSeePayments ? (
            METHODS.map((m) => (
              <span key={m} className="inline-flex items-center gap-1.5">
                <span className="text-ink-secondary">{shortPaymentLabel(m, locale)}:</span>
                <strong className="font-semibold text-ink-primary">
                  {formatMoney(report.totals.paymentBreakdown[m], locale)} {currencyLabel}
                </strong>
              </span>
            ))
          ) : (
            <span className="inline-flex items-center gap-1 text-ink-muted">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'محجوب حسب صلاحياتك', 'Restricted')}</span>
            </span>
          )}
        </div>

        {/* Employee Filter & Breakdown */}
        <div
          ref={employeeBreakdownRef}
          data-testid="employee-breakdown-section"
          className="border-t border-border"
        >
          <div className="px-4 sm:px-5 py-3 bg-surface border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h4 className="text-sm font-semibold text-ink-primary">
              {t(locale, 'تفصيل الموظفين والفواتير', 'Employees & Invoices')}
            </h4>

            <div className="flex items-center gap-2 shrink-0">
              <SelectField
                size="sm"
                aria-label={t(locale, 'تصفية حسب الموظف', 'Filter by employee')}
                containerClassName="flex-1 sm:w-52"
                value={selectedEmployee ? selectedEmployee.userId : ''}
                onChange={(e) => onSelectMemberId(e.target.value)}
              >
                <option value="">{t(locale, 'كل الموظفين', 'All employees')}</option>
                {report.employees.map((e) => (
                  <option key={e.userId} value={e.userId}>
                    {e.userName} {e.status !== 'ACTIVE' ? `(${e.status})` : ''}
                  </option>
                ))}
              </SelectField>
              {selectedEmployee && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<X className="w-3.5 h-3.5" />}
                  onClick={() => onSelectMemberId('')}
                >
                  {t(locale, 'الكل', 'All')}
                </Button>
              )}
            </div>
          </div>

          <div className="divide-y divide-border">
            {displayedEmployees.map((emp) => (
              <div key={emp.userId} className="px-4 sm:px-5 py-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-ink-primary">{emp.userName}</div>
                    <div className="text-ink-muted">
                      {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                      {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                      {emp.isHistoricalOnly ? t(locale, ' • سجل تاريخي', ' • Historical') : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 ps-num ms-auto">
                    <div className="text-end">
                      <div className="font-semibold text-sm text-primary">
                        {formatMoney(emp.completedSalesTotal, locale)} {currencyLabel}
                      </div>
                      <div className="text-ink-muted">
                        {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                        {canSeeProfit
                          ? ` • ${t(locale, 'ربح:', 'profit:')} ${formatMoney(emp.completedNetProfit, locale)}`
                          : ''}
                      </div>
                    </div>

                    {!selectedEmployee && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onSelectMemberId(emp.userId);
                          window.requestAnimationFrame(() => {
                            window.requestAnimationFrame(() => {
                              focusAndHighlightElement(selectedInvoicesRef.current);
                            });
                          });
                        }}
                      >
                        {t(locale, 'فواتيره', 'Invoices')}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-muted ps-num">
                  <span>
                    {t(locale, 'مرتجع / ملغاة:', 'Ret / Void:')}{' '}
                    <span className="text-warning font-medium">
                      {emp.returnedSalesCount} / {emp.voidedSalesCount}
                    </span>
                  </span>
                  <span>
                    {t(locale, 'مشتريات / جرد:', 'Purch / Adj:')}{' '}
                    <span className="text-ink-primary font-medium">
                      {emp.purchasesCount} / {emp.stockAdjustmentsCount}
                    </span>
                  </span>
                  {canSeePayments &&
                    METHODS.filter((m) => emp.paymentBreakdown[m] > 0).map((m) => (
                      <span key={`${emp.userId}-${m}`} className="inline-flex items-center gap-1">
                        <span>{shortPaymentLabel(m, locale)}:</span>
                        <span className="text-ink-primary font-medium">
                          {formatMoney(emp.paymentBreakdown[m], locale)} {currencyLabel}
                        </span>
                      </span>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Period Invoices List */}
        <div
          ref={selectedInvoicesRef}
          data-testid="employee-invoices-section"
          className="border-t border-border"
        >
          <div className="px-4 sm:px-5 py-2.5 bg-subtle/45 border-b border-border flex items-center justify-between gap-2 text-xs font-medium text-ink-secondary ps-num">
            <span>
              {selectedEmployee
                ? t(
                    locale,
                    `فواتير ${selectedEmployee.userName} (${filteredPeriodSales.length})`,
                    `${selectedEmployee.userName} Invoices (${filteredPeriodSales.length})`
                  )
                : t(
                    locale,
                    `فواتير الفترة (${filteredPeriodSales.length})`,
                    `Period Invoices (${filteredPeriodSales.length})`
                  )}
            </span>
          </div>

          {filteredPeriodSales.length === 0 ? (
            <EmptyState
              title={t(locale, 'لا توجد مبيعات في هذه الفترة', 'No sales in this period')}
              className="py-8"
            />
          ) : (
            <div className="divide-y divide-border max-h-80 overflow-y-auto">
              {visiblePeriodSales.map((s) => {
                const itemsList = s.items ?? [];
                const previewText = itemsList
                  .map((i) => i.productName)
                  .join(locale === 'en' ? ', ' : ' ، ');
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
                    className="px-4 sm:px-5 py-3 flex flex-col gap-1.5 text-xs ps-num hover:bg-subtle/45 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="ps-stamp">{s.receiptNumber}</span>
                        <span className="text-ink-muted">
                          {new Date(s.createdAt).toLocaleString(locale === 'en' ? 'en-US' : 'ar-EG', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {!selectedEmployee && (
                          <span className="font-medium text-ink-secondary truncate max-w-[140px]">
                            • <BidiText text={s.createdByUserName} />
                          </span>
                        )}
                        {s.status !== 'COMPLETED' && (
                          <Badge tone={s.status === 'RETURNED' ? 'warning' : 'danger'}>
                            {s.status}
                          </Badge>
                        )}
                      </div>
                      <span className="font-semibold text-sm text-ink-primary">
                        {formatMoney(s.totalAmount, locale)} {currencyLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="text-ink-muted truncate min-w-0">
                        <span className="font-medium text-ink-primary">
                          {itemsList.length} {t(locale, 'أصناف', 'items')}
                        </span>
                        {previewText ? (
                          <>
                            {' • '}
                            <BidiText text={previewText} />
                          </>
                        ) : null}
                      </div>
                      <span className="ps-link text-xs shrink-0">
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t(locale, 'عرض', 'View')}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredPeriodSales.length > invoicesLimit && (
            <div className="p-3 bg-subtle/45 border-t border-border flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setInvoicesLimit((prev) => prev + 25)}
              >
                {t(
                  locale,
                  `عرض المزيد (${filteredPeriodSales.length - invoicesLimit})`,
                  `Show More (${filteredPeriodSales.length - invoicesLimit})`
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
    </section>
  );
};
