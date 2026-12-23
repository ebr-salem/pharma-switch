import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowUpLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Receipt,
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
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  SectionHeader,
  SelectField,
} from '../components/ui';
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
    <div className="px-3 py-4 sm:px-5 sm:py-6 max-w-6xl mx-auto space-y-6">
      <SectionHeader
        as="h2"
        size="page"
        title={t(locale, 'ملخص الصيدلية اليومي', 'Daily Pharmacy Summary')}
        subtitle={t(
          locale,
          'نظرة عملية سريعة على المبيعات والربح والنواقص والصلاحيات',
          'Operational overview of sales, profit, shortages, and expiry alerts'
        )}
        badge={<span className="ps-stamp">{todayIso}</span>}
      />

      {/* Unified 4-Column Operational Summary Strip (No icon tiles, no repeated boxes) */}
      <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse divide-border">
          {/* Today's Sales */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-ink-muted">
                {t(locale, 'مبيعات اليوم', "Today's Sales")}
              </div>
              <div className="text-2xl font-bold text-ink-primary ps-num leading-tight">
                {formatMoney(summary.todaySalesTotal, locale)}{' '}
                <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
              </div>
              <div className="text-xs text-ink-secondary ps-num leading-relaxed">
                <span>
                  {summary.todayInvoicesCount} {t(locale, 'فاتورة', 'inv')}
                </span>
                {canSeePayments && (
                  <>
                    {' • '}
                    <span>
                      {t(locale, 'نقدي:', 'Cash:')}{' '}
                      {formatMoney(summary.todayPaymentBreakdown.CASH, locale)}
                    </span>
                    {summary.todayPaymentBreakdown.INSTAPAY > 0 && (
                      <>
                        {' • '}
                        <bdi dir="ltr">
                          InstaPay: {formatMoney(summary.todayPaymentBreakdown.INSTAPAY, locale)}
                        </bdi>
                      </>
                    )}
                    {summary.todayPaymentBreakdown.WALLET + summary.todayPaymentBreakdown.CARD > 0 && (
                      <>
                        {' • '}
                        <span>
                          {t(locale, 'أخرى:', 'Other:')}{' '}
                          {formatMoney(
                            summary.todayPaymentBreakdown.WALLET +
                              summary.todayPaymentBreakdown.CARD,
                            locale
                          )}
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setTodayEmployeeFilter('ALL');
                setTodayInvoicesOpen(true);
              }}
              className="text-xs ps-link self-start"
            >
              <span>{t(locale, 'عرض فواتير اليوم', "View today's invoices")}</span>
              <NavArrow className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* True Net Profit */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-ink-muted">
                {t(locale, 'صافي الربح الفعلي', 'True Net Profit')}
              </div>
              {canSeeProfit ? (
                <>
                  <div className="text-2xl font-bold text-success ps-num leading-tight">
                    {formatMoney(summary.todayNetProfit, locale)}{' '}
                    <span className="text-xs font-medium text-success/80">{currencyLabel}</span>
                  </div>
                  <div className="text-xs text-ink-secondary ps-num">
                    {t(locale, 'هامش الربح بعد البونص:', 'Margin after bonus:')}{' '}
                    <bdi dir="ltr" className="font-medium text-ink-primary">
                      {formatMoney(summary.todayProfitMarginPct, locale)}%
                    </bdi>
                  </div>
                </>
              ) : (
                <div className="pt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(locale, 'متاح للمالك فقط', 'Owner permission required')}</span>
                </div>
              )}
            </div>
          </div>

          {/* Shortages & Critical Expiry */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-ink-muted">
                {t(locale, 'نواقص وصلاحيات', 'Shortages & Expiry')}
              </div>
              <div className="flex items-baseline gap-5 ps-num">
                <div>
                  <span className="text-2xl font-bold text-warning">
                    {summary.lowStockItems.length}
                  </span>
                  <span className="text-xs text-ink-muted ms-1">
                    {t(locale, 'نواقص', 'low')}
                  </span>
                </div>
                <div>
                  <span className="text-2xl font-bold text-danger">
                    {summary.expiringSoonBatches.length + summary.expiredBatches.length}
                  </span>
                  <span className="text-xs text-ink-muted ms-1">
                    {t(locale, 'صلاحية', 'expiry')}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => jumpToSection('inventory', 'inventory-alerts-section')}
              className="text-xs ps-link self-start"
            >
              <span>{t(locale, 'مراجعة في المخزون', 'Review in Inventory')}</span>
              <NavArrow className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Supplier Payables & Stock Valuation */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-ink-muted">
                {t(locale, 'مستحقات الموردين', 'Supplier Payables')}
              </div>
              <div className="text-2xl font-bold text-ink-primary ps-num leading-tight">
                {formatMoney(summary.totalSupplierPayables, locale)}{' '}
                <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
              </div>
              {canSeeProfit ? (
                <div className="text-xs text-ink-secondary ps-num leading-relaxed">
                  {t(locale, 'تكلفة المخزون:', 'Stock cost:')}{' '}
                  {formatMoney(summary.totalInventoryCostValue, locale)} {currencyShort}
                  {' • '}
                  {t(locale, 'بيع:', 'retail:')}{' '}
                  {formatMoney(summary.totalInventoryRetailValue, locale)} {currencyShort}
                </div>
              ) : (
                <div className="text-xs text-ink-muted">
                  {t(locale, 'إجمالي الآجل للمخازن', 'Total due to suppliers')}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Today's Team Sales & Payment Breakdown */}
      {canSeeEmployeePerf && teamToday && (
        <section className="space-y-3">
          <SectionHeader
            as="h3"
            title={t(locale, 'مبيعات الفريق اليوم', "Today's Team Sales")}
            subtitle={t(
              locale,
              'توزيع الفواتير وطرق الدفع لكل موظف',
              'Invoice totals and payment split per team member'
            )}
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => jumpToSection('settings', 'settings-accountability')}
              >
                {t(locale, 'التقرير الكامل', 'Full Report')}
              </Button>
            }
          />

          <div className="bg-surface border border-border rounded-[10px] overflow-hidden divide-y divide-border">
            {teamToday.employees.map((emp) => (
              <div
                key={emp.userId}
                className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-sm"
              >
                <div className="min-w-0">
                  <div dir="auto" className="font-medium text-ink-primary truncate">
                    {emp.userName}
                  </div>
                  <div className="text-xs text-ink-muted">
                    {locale === 'en' ? getRoleLabelEnglish(emp.role) : getRoleLabelArabic(emp.role)}
                    {emp.status !== 'ACTIVE' ? ` • ${emp.status}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 ps-num">
                  {canSeePayments && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {emp.paymentBreakdown.CASH > 0 && (
                        <Badge tone="neutral">
                          {t(locale, 'نقدي', 'Cash')}: {formatMoney(emp.paymentBreakdown.CASH, locale)}
                        </Badge>
                      )}
                      {emp.paymentBreakdown.INSTAPAY > 0 && (
                        <Badge tone="primary">
                          <bdi dir="ltr">InstaPay: {formatMoney(emp.paymentBreakdown.INSTAPAY, locale)}</bdi>
                        </Badge>
                      )}
                      {emp.paymentBreakdown.WALLET > 0 && (
                        <Badge tone="warning">
                          {t(locale, 'محفظة', 'Wallet')}: {formatMoney(emp.paymentBreakdown.WALLET, locale)}
                        </Badge>
                      )}
                      {emp.paymentBreakdown.CARD > 0 && (
                        <Badge tone="info">
                          {t(locale, 'بطاقة', 'Card')}: {formatMoney(emp.paymentBreakdown.CARD, locale)}
                        </Badge>
                      )}
                      {emp.completedSalesCount === 0 && (
                        <span className="text-xs text-ink-muted">
                          {t(locale, 'لا توجد مبيعات اليوم', 'No sales today')}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="text-end shrink-0 min-w-[96px]">
                    <div className="font-semibold text-sm text-primary">
                      {formatMoney(emp.completedSalesTotal, locale)} {currencyLabel}
                    </div>
                    <div className="text-xs text-ink-muted">
                      {emp.completedSalesCount} {t(locale, 'فاتورة', 'inv')}
                    </div>
                  </div>

                  {(emp.completedSalesCount > 0 ||
                    emp.returnedSalesCount > 0 ||
                    emp.voidedSalesCount > 0) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Eye className="w-3.5 h-3.5" />}
                      onClick={() => {
                        setTodayEmployeeFilter(emp.userId);
                        setTodayInvoicesOpen(true);
                      }}
                    >
                      {t(locale, 'فواتيره', 'View')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Actionable Queues: Shortages & Expiry */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Shortages Queue */}
        <section className="space-y-3">
          <SectionHeader
            as="h3"
            title={t(locale, 'قائمة النواقص للطلب', 'Restock List')}
            actions={
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5 text-primary" />}
                onClick={() => jumpToSection('purchases', 'purchases-new-invoice')}
              >
                {t(locale, 'طلب فاتورة', 'Order')}
              </Button>
            }
          />

          <div className="bg-surface border border-border rounded-[10px] overflow-hidden divide-y divide-border">
            {summary.lowStockItems.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-5 h-5 text-success" />}
                title={t(locale, 'لا توجد نواقص حالياً', 'No shortages')}
                description={t(
                  locale,
                  'جميع الأصناف فوق حد إعادة الطلب.',
                  'All medicines are above reorder level.'
                )}
                className="py-8"
              />
            ) : (
              summary.lowStockItems.map((item) => (
                <div
                  key={item.productId}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-sm ps-num"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-ink-primary truncate">
                      <BidiText text={item.productName} />
                    </div>
                    <div className="text-xs text-ink-muted mt-0.5">
                      {t(locale, 'المتبقي:', 'Remaining:')}{' '}
                      <span className="text-warning font-medium">
                        {item.availableBoxes} {t(locale, 'علبة', 'boxes')}
                      </span>{' '}
                      • {t(locale, 'حد الطلب:', 'min:')} {item.reorderLevelBoxes}
                    </div>
                  </div>
                  <Badge tone="primary" className="shrink-0">
                    {t(locale, `مقترح ${item.suggestedOrderBoxes}`, `Order ${item.suggestedOrderBoxes}`)}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Expiry Watchlist */}
        <section className="space-y-3">
          <SectionHeader
            as="h3"
            title={t(locale, 'تنبيهات الصلاحية', 'Expiry Watchlist')}
          />

          <div className="bg-surface border border-border rounded-[10px] overflow-hidden divide-y divide-border">
            {summary.expiredBatches.length === 0 && summary.expiringSoonBatches.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-5 h-5 text-success" />}
                title={t(locale, 'لا توجد تنبيهات صلاحية', 'No expiry alerts')}
                description={t(
                  locale,
                  'لا توجد تشغيلات منتهية أو قريبة الانتهاء خلال 90 يوماً.',
                  'No expired or near-expiry batches within 90 days.'
                )}
                className="py-8"
              />
            ) : (
              <>
                {summary.expiredBatches.map((b) => (
                  <div
                    key={b.batchId}
                    className="px-4 py-3 bg-danger-soft/75 flex items-start sm:items-center justify-between gap-3 text-xs ps-num"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Ban className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-medium text-ink-primary flex flex-wrap items-center gap-1.5">
                          <BidiText text={b.productName} />
                          <span className="ps-stamp bg-surface border-danger-border text-danger">
                            LOT {b.batchNumber}
                          </span>
                        </div>
                        <div className="text-danger">
                          {t(
                            locale,
                            `منتهي منذ ${Math.abs(b.daysRemaining)} يوم — محظور البيع`,
                            `Expired ${Math.abs(b.daysRemaining)}d ago — auto-blocked`
                          )}
                        </div>
                      </div>
                    </div>
                    <Badge tone="danger" className="shrink-0">
                      {b.equivalentBoxes} {t(locale, 'علبة', 'box')}
                    </Badge>
                  </div>
                ))}

                {summary.expiringSoonBatches.map((b) => (
                  <div
                    key={b.batchId}
                    className="px-4 py-3 bg-warning-soft/70 flex items-start sm:items-center justify-between gap-3 text-xs ps-num"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle
                        className="w-4 h-4 text-warning shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-medium text-ink-primary flex flex-wrap items-center gap-1.5">
                          <BidiText text={b.productName} />
                          <span className="ps-stamp bg-surface border-warning-border text-warning">
                            LOT {b.batchNumber}
                          </span>
                          <span className="ps-stamp bg-surface border-warning-border text-warning">
                            EXP {b.expiryDate}
                          </span>
                        </div>
                        <div className="text-warning">
                          {t(
                            locale,
                            `ينتهي خلال ${b.daysRemaining} يوم — يُصرف أولاً`,
                            `Expires in ${b.daysRemaining}d — prioritized first`
                          )}
                        </div>
                      </div>
                    </div>
                    <Badge tone="warning" className="shrink-0">
                      {b.equivalentBoxes} {t(locale, 'علبة', 'box')}
                    </Badge>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Today's Sales Invoices Modal */}
      <Modal
        isOpen={todayInvoicesOpen}
        onClose={() => setTodayInvoicesOpen(false)}
        title={t(locale, 'فواتير مبيعات اليوم', "Today's Sales Invoices")}
        headerBadge={<span className="ps-stamp">{todayIso}</span>}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="xl"
        bodyClassName="p-0"
      >
        {canSeeEmployeePerf && (
          <div className="px-5 py-3 bg-subtle/60 border-b border-border flex items-center justify-between gap-3 flex-wrap">
            <span className="text-xs font-medium text-ink-secondary ps-num">
              {filteredTodaySales.length} {t(locale, 'فاتورة', 'invoice(s)')}
            </span>
            <SelectField
              size="sm"
              aria-label={t(locale, 'تصفية حسب الموظف', 'Filter by employee')}
              containerClassName="w-full sm:w-56"
              value={todayEmployeeFilter}
              onChange={(e) => setTodayEmployeeFilter(e.target.value)}
            >
              <option value="ALL">
                {t(locale, `كل الموظفين (${todaySales.length})`, `All employees (${todaySales.length})`)}
              </option>
              {pharmacyUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </SelectField>
          </div>
        )}

        {filteredTodaySales.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-6 h-6" />}
            title={t(locale, 'لا توجد فواتير مبيعات اليوم', 'No sales invoices today')}
          />
        ) : (
          <div className="divide-y divide-border">
            {filteredTodaySales.map((sale) => {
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
                  className="px-5 py-3.5 space-y-1.5 text-xs ps-num hover:bg-subtle/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="ps-stamp">{sale.receiptNumber}</span>
                      <span className="text-ink-muted">
                        {new Date(sale.createdAt).toLocaleTimeString(
                          locale === 'en' ? 'en-EG' : 'ar-EG',
                          { hour: '2-digit', minute: '2-digit' }
                        )}
                      </span>
                      <span className="font-medium text-ink-secondary truncate max-w-[160px]">
                        • <BidiText text={sale.createdByUserName} />
                      </span>
                      {sale.status !== 'COMPLETED' && (
                        <Badge tone={sale.status === 'RETURNED' ? 'warning' : 'danger'}>
                          {sale.status === 'RETURNED'
                            ? t(locale, 'مرتجع', 'Returned')
                            : t(locale, 'ملغاة', 'Voided')}
                        </Badge>
                      )}
                    </div>
                    <span className="font-semibold text-sm text-primary">
                      {formatMoney(sale.totalAmount, locale)} {currencyLabel}
                    </span>
                  </div>

                  {canSeePayments && (sale.payments ?? []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {(sale.payments ?? []).map((p, idx) => (
                        <Badge key={`${sale.id}-dash-pay-${idx}`} tone="neutral">
                          {getPaymentMethodLabel(p.method, locale)}: {formatMoney(p.amount, locale)}{' '}
                          {currencyShort}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <div className="text-ink-muted truncate min-w-0">
                      <span className="text-ink-primary font-medium">
                        {itemsList.length} {t(locale, 'أصناف', 'items')}
                      </span>
                      {previewText ? (
                        <>
                          {' • '}
                          <BidiText text={previewText} />
                        </>
                      ) : null}
                    </div>
                    <span className="ps-link text-xs inline-flex items-center gap-1 shrink-0">
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t(locale, 'عرض', 'View')}</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
    </div>
  );
};
