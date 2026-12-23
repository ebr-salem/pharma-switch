import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Ban, RotateCcw } from 'lucide-react';
import {
  getPaymentMethodLabel,
  hasAnyPermission,
  hasPermission,
  roundMoney,
  type Product,
  type PurchaseInvoice,
  type SaleInvoice,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { useApp } from '../context/AppContext';
import { BidiText } from './BidiText';
import { CopyBarcodeChip } from './CopyBarcodeChip';
import { Badge, Button, Modal } from './ui';
import {
  formatMoney,
  formatStockForLocale,
  formatUnitForLocale,
  t,
} from '../i18n/teamTranslations';

interface SaleInvoiceDetailsModalProps {
  sale: SaleInvoice | null;
  onClose: () => void;
}

export const SaleInvoiceDetailsModal: React.FC<SaleInvoiceDetailsModalProps> = ({
  sale,
  onClose,
}) => {
  const { activePharmacy, activeUser, showToast, locale } = useApp();
  const [confirmMode, setConfirmMode] = useState<'RETURN' | 'VOID' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const liveSale =
    useLiveQuery(async () => {
      if (!sale) return null;
      return (await localDb.sales.get(sale.id)) ?? sale;
    }, [sale?.id]) ?? sale;

  const products =
    useLiveQuery(async () => {
      if (!liveSale) return [];
      return localDb.products.where('pharmacyId').equals(liveSale.pharmacyId).toArray();
    }, [liveSale?.pharmacyId]) ?? [];

  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  useEffect(() => {
    setConfirmMode(null);
    setSubmitting(false);
  }, [sale?.id]);

  if (!sale || !liveSale) return null;

  const canSeeProfit = activeUser ? hasPermission(activeUser, 'VIEW_PROFIT_NUMBERS') : false;
  const canSeePayments = Boolean(
    activeUser &&
      (hasPermission(activeUser, 'VIEW_PAYMENT_BREAKDOWN') ||
        liveSale.createdByUserId === activeUser.id)
  );
  const canReturn = activeUser ? hasPermission(activeUser, 'POS_RETURN') : false;
  const canVoid = activeUser ? hasPermission(activeUser, 'POS_VOID_INVOICE') : false;

  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const items = liveSale.items ?? [];
  const totalDispensedUnits = items.reduce((sum, i) => sum + (i.unitQuantity || 0), 0);
  const subtotal = liveSale.subtotal ?? liveSale.totalAmount;
  const discountTotal = liveSale.discountTotal ?? 0;
  const marginPct =
    liveSale.totalAmount > 0
      ? roundMoney((liveSale.netProfit / liveSale.totalAmount) * 100)
      : 0;

  const handleConfirmStatusAction = async () => {
    if (!activePharmacy || !activeUser || !confirmMode || submitting) return;
    setSubmitting(true);
    try {
      await OfflinePharmacyService.returnOrVoidSale({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        saleId: liveSale.id,
        mode: confirmMode,
      });
      showToast(
        confirmMode === 'VOID'
          ? t(locale, 'تم إلغاء الفاتورة وإرجاع الرصيد للمخزن', 'Invoice voided & stock restored')
          : t(locale, 'تم تسجيل مرتجع العميل بنجاح', 'Customer return recorded'),
        'success'
      );
      setConfirmMode(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'فشلت العملية', 'Operation failed'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const formattedCreatedAt = new Date(liveSale.createdAt).toLocaleString(
    locale === 'en' ? 'en-US' : 'ar-EG',
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  );

  const formattedChangedAt = liveSale.statusChangedAt
    ? new Date(liveSale.statusChangedAt).toLocaleString(
        locale === 'en' ? 'en-US' : 'ar-EG',
        {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }
      )
    : null;

  const statusBadge =
    liveSale.status === 'COMPLETED' ? (
      <Badge tone="success">{t(locale, 'مكتملة', 'Completed')}</Badge>
    ) : liveSale.status === 'RETURNED' ? (
      <Badge tone="warning">{t(locale, 'مرتجع عميل', 'Returned')}</Badge>
    ) : (
      <Badge tone="danger">{t(locale, 'ملغاة', 'Voided')}</Badge>
    );

  const footerContent = confirmMode ? (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div
        className={`text-xs font-medium ${
          confirmMode === 'VOID' ? 'text-danger' : 'text-warning'
        }`}
      >
        {confirmMode === 'VOID'
          ? t(
              locale,
              `تأكيد إلغاء الفاتورة ${liveSale.receiptNumber} وإعادة الرصيد للمخزن؟`,
              `Void invoice ${liveSale.receiptNumber} and restore stock?`
            )
          : t(
              locale,
              `تأكيد تسجيل مرتجع عميل للفاتورة ${liveSale.receiptNumber}؟`,
              `Record customer return for invoice ${liveSale.receiptNumber}?`
            )}
      </div>
      <div className="flex items-center justify-end gap-2 shrink-0">
        <Button
          variant="secondary"
          size="sm"
          disabled={submitting}
          onClick={() => setConfirmMode(null)}
        >
          {t(locale, 'تراجع', 'Cancel')}
        </Button>
        <Button
          variant={confirmMode === 'VOID' ? 'destructive' : 'primary'}
          size="sm"
          loading={submitting}
          onClick={() => void handleConfirmStatusAction()}
        >
          {confirmMode === 'VOID'
            ? t(locale, 'تأكيد الإلغاء', 'Confirm Void')
            : t(locale, 'تأكيد المرتجع', 'Confirm Return')}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {liveSale.status === 'COMPLETED' && canReturn && (
          <Button
            variant="secondary"
            size="sm"
            icon={<RotateCcw className="w-3.5 h-3.5 text-warning" />}
            onClick={() => setConfirmMode('RETURN')}
          >
            {t(locale, 'مرتجع عميل', 'Customer Return')}
          </Button>
        )}
        {liveSale.status === 'COMPLETED' && canVoid && (
          <Button
            variant="destructive-outline"
            size="sm"
            icon={<Ban className="w-3.5 h-3.5" />}
            onClick={() => setConfirmMode('VOID')}
          >
            {t(locale, 'إلغاء الفاتورة', 'Void Invoice')}
          </Button>
        )}
      </div>

      <Button variant="secondary" size="sm" onClick={onClose} className="ms-auto">
        {t(locale, 'إغلاق', 'Close')}
      </Button>
    </div>
  );

  return (
    <Modal
      isOpen={Boolean(sale)}
      onClose={onClose}
      title={t(locale, 'تفاصيل فاتورة البيع', 'Sale Invoice Details')}
      headerBadge={
        <div className="flex items-center gap-1.5">
          <span className="ps-stamp">{liveSale.receiptNumber}</span>
          {statusBadge}
        </div>
      }
      closeLabel={t(locale, 'إغلاق', 'Close')}
      size="xl"
      bodyClassName="p-0"
      footer={footerContent}
      zIndexClass="z-[70]"
      data-testid="sale-invoice-details-modal"
    >
      {/* Status Audit Strip */}
      {liveSale.status !== 'COMPLETED' && (
        <div
          className={`px-5 py-3 border-b flex items-start gap-2.5 text-xs ${
            liveSale.status === 'RETURNED'
              ? 'bg-warning-soft border-warning-border text-warning'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5 min-w-0">
            <div className="font-medium">
              {liveSale.status === 'RETURNED'
                ? t(
                    locale,
                    'تم تسجيل مرتجع عميل لهذه الفاتورة وإعادة الكميات للتشغيلات.',
                    'This invoice was returned by the customer and stock was restored.'
                  )
                : t(
                    locale,
                    'تم إلغاء هذه الفاتورة وإعادة الكميات للتشغيلات.',
                    'This invoice was voided and stock was restored.'
                  )}
            </div>
            {(liveSale.statusChangedByUserName || formattedChangedAt) && (
              <div className="text-xs opacity-90 flex flex-wrap items-center gap-x-2">
                {liveSale.statusChangedByUserName && (
                  <span>
                    {t(locale, 'بواسطة:', 'By:')}{' '}
                    <BidiText text={liveSale.statusChangedByUserName} />
                  </span>
                )}
                {formattedChangedAt && <span className="ps-num">• {formattedChangedAt}</span>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Invoice Metadata */}
      <div className="bg-subtle/60 border-b border-border px-5 py-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="min-w-0">
            <div className="text-ink-muted">{t(locale, 'التاريخ والوقت', 'Date & Time')}</div>
            <div className="font-medium text-ink-primary mt-0.5 ps-num">{formattedCreatedAt}</div>
          </div>
          <div className="min-w-0">
            <div className="text-ink-muted">{t(locale, 'البائع / الكاشير', 'Cashier / Seller')}</div>
            <div className="font-medium text-ink-primary mt-0.5 truncate">
              <BidiText text={liveSale.createdByUserName} />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-ink-muted">{t(locale, 'إجمالي الأصناف', 'Total Items')}</div>
            <div className="font-medium text-ink-primary mt-0.5 ps-num">
              {items.length} {t(locale, 'صنف', 'item(s)')} • {totalDispensedUnits}{' '}
              {t(locale, 'وحدة مصروفة', 'dispensed')}
            </div>
          </div>
        </div>

        {liveSale.notes && liveSale.notes.trim() && (
          <div className="pt-2 border-t border-border text-xs text-ink-secondary">
            <span className="text-ink-muted">{t(locale, 'ملاحظات:', 'Notes:')} </span>
            <BidiText text={liveSale.notes} />
          </div>
        )}
      </div>

      {/* Sold Products */}
      <div className="px-5 py-2.5 bg-surface border-b border-border flex items-center justify-between text-xs font-semibold text-ink-secondary">
        <span>{t(locale, 'الأصناف المباعة', 'Products Sold')}</span>
        <span className="ps-stamp">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-ink-muted">
          {t(locale, 'لا توجد أصناف مسجلة داخل هذه الفاتورة.', 'No items recorded in this invoice.')}
        </div>
      ) : (
        <div className="divide-y divide-border bg-surface">
          {items.map((item, idx) => {
            const product = productsById.get(item.productId);
            const allocations = item.allocations ?? [];
            const unitLabel = formatUnitForLocale(item.unitType, locale);
            const itemCogs = roundMoney(item.unitNetCost * item.unitQuantity);
            return (
              <div key={item.id || `${item.productId}-${idx}`} className="px-5 py-3.5 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[15px] font-semibold text-ink-primary leading-snug">
                      <BidiText text={item.productName} />
                    </div>
                    {product?.activeIngredient && (
                      <div dir="auto" className="text-xs text-ink-muted truncate">
                        {product.activeIngredient}
                      </div>
                    )}
                  </div>

                  <div className="text-end shrink-0 ps-num">
                    <div className="font-semibold text-sm text-ink-primary">
                      {formatMoney(item.lineTotal, locale)}{' '}
                      <span className="text-xs font-normal text-ink-muted">{currencyLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary ps-num">
                  <span className="font-medium text-ink-primary">
                    {item.unitQuantity} {unitLabel}
                  </span>
                  <span>
                    {t(locale, 'سعر الوحدة:', 'Unit:')} {formatMoney(item.unitPrice, locale)}{' '}
                    {currencyLabel}
                  </span>
                  {item.discountAmount > 0 && (
                    <span className="text-warning font-medium">
                      {t(locale, 'خصم:', 'Disc:')} -{formatMoney(item.discountAmount, locale)}{' '}
                      {currencyLabel}
                    </span>
                  )}
                </div>

                {(allocations.length > 0 || product?.barcode) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {allocations.map((alloc, aIdx) => (
                      <React.Fragment key={`${item.id}-alloc-${alloc.batchId}-${aIdx}`}>
                        <span className="ps-stamp">LOT {alloc.batchNumber}</span>
                        <span className="ps-stamp">EXP {alloc.expiryDate}</span>
                        {allocations.length > 1 && (
                          <span className="text-xs text-ink-muted ps-num">
                            (
                            {product
                              ? formatStockForLocale(product, alloc.deductedBaseUnits, locale)
                              : `${alloc.deductedBaseUnits} u`}
                            {' • '}
                            {formatMoney(alloc.salePricePerBox, locale)} {currencyLabel})
                          </span>
                        )}
                      </React.Fragment>
                    ))}
                    {product?.barcode && (
                      <CopyBarcodeChip barcode={product.barcode} className="text-ink-muted" />
                    )}
                  </div>
                )}

                {canSeeProfit && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ps-num pt-0.5">
                    <span className="text-ink-muted">
                      {t(locale, 'التكلفة:', 'Cost:')}{' '}
                      <span className="text-ink-primary font-medium">
                        {formatMoney(itemCogs, locale)} {currencyLabel}
                      </span>
                    </span>
                    <span className="text-success font-medium">
                      {t(locale, 'صافي الربح:', 'Profit:')}{' '}
                      {formatMoney(item.lineProfit, locale)} {currencyLabel}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Financial Summary */}
      <div className="bg-subtle/60 border-t border-border px-5 py-4 space-y-2 text-sm ps-num">
        <div className="flex items-center justify-between gap-2 text-ink-secondary">
          <span>{t(locale, 'الإجمالي قبل الخصم', 'Subtotal')}</span>
          <span className="text-ink-primary font-medium">
            {formatMoney(subtotal, locale)} {currencyLabel}
          </span>
        </div>

        {discountTotal > 0 && (
          <div className="flex items-center justify-between gap-2 text-warning font-medium">
            <span>{t(locale, 'إجمالي الخصم', 'Total Discount')}</span>
            <span>
              -{formatMoney(discountTotal, locale)} {currencyLabel}
            </span>
          </div>
        )}

        <div className="border-t border-dashed border-border-strong pt-2.5 flex items-baseline justify-between gap-2">
          <span className="font-semibold text-ink-primary">
            {t(locale, 'صافي الفاتورة النهائي', 'Final Total')}
          </span>
          <span className="text-xl font-bold text-primary leading-none">
            {formatMoney(liveSale.totalAmount, locale)}{' '}
            <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
          </span>
        </div>

        {canSeePayments && (liveSale.payments ?? []).length > 0 && (
          <div className="pt-2.5 border-t border-border flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-ink-muted me-1">{t(locale, 'طرق الدفع:', 'Payments:')}</span>
            {(liveSale.payments ?? []).map((p, idx) => (
              <Badge key={`${liveSale.id}-pay-${idx}`} tone="neutral">
                {getPaymentMethodLabel(p.method, locale)}: {formatMoney(p.amount, locale)}{' '}
                {currencyLabel}
              </Badge>
            ))}
          </div>
        )}

        {canSeeProfit && (
          <div className="pt-2.5 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">
              {t(locale, 'تكلفة البضاعة (COGS):', 'True COGS:')}{' '}
              <span className="text-ink-primary font-medium">
                {formatMoney(liveSale.totalCogs, locale)} {currencyLabel}
              </span>
            </span>
            <span className="text-success font-semibold">
              {t(locale, 'صافي الربح الفعلي:', 'Net Profit:')}{' '}
              {formatMoney(liveSale.netProfit, locale)} {currencyLabel} (
              <bdi dir="ltr">{marginPct}%</bdi>)
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
};

interface PurchaseInvoiceDetailsModalProps {
  purchase: PurchaseInvoice | null;
  onClose: () => void;
}

export const PurchaseInvoiceDetailsModal: React.FC<PurchaseInvoiceDetailsModalProps> = ({
  purchase,
  onClose,
}) => {
  const { activeUser, locale } = useApp();

  const livePurchase =
    useLiveQuery(async () => {
      if (!purchase) return null;
      return (await localDb.purchases.get(purchase.id)) ?? purchase;
    }, [purchase?.id]) ?? purchase;

  if (!purchase || !livePurchase) return null;

  const canSeeCostAnalytics = activeUser
    ? hasAnyPermission(activeUser, ['VIEW_PROFIT_NUMBERS', 'PURCHASE_CREATE'])
    : false;
  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const items = livePurchase.items ?? [];
  const isReturn = Boolean(livePurchase.isReturn) || livePurchase.status === 'RETURNED';
  const isPartial = livePurchase.status === 'RECEIVED_PARTIAL';

  const formattedCreatedAt = new Date(livePurchase.createdAt).toLocaleString(
    locale === 'en' ? 'en-US' : 'ar-EG',
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  );

  const statusBadge = isReturn ? (
    <Badge tone="danger">{t(locale, 'مرتجع مورد', 'Supplier Return')}</Badge>
  ) : isPartial ? (
    <Badge tone="warning">{t(locale, 'استلام جزئي', 'Partial Receipt')}</Badge>
  ) : (
    <Badge tone="success">{t(locale, 'مستلمة بالكامل', 'Received Full')}</Badge>
  );

  return (
    <Modal
      isOpen={Boolean(purchase)}
      onClose={onClose}
      title={t(locale, 'تفاصيل فاتورة المشتريات', 'Purchase Invoice Details')}
      headerBadge={
        <div className="flex items-center gap-1.5">
          <span className="ps-stamp">{livePurchase.invoiceNumber}</span>
          {statusBadge}
        </div>
      }
      closeLabel={t(locale, 'إغلاق', 'Close')}
      size="xl"
      bodyClassName="p-0"
      zIndexClass="z-[70]"
      data-testid="purchase-invoice-details-modal"
      footer={
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t(locale, 'إغلاق', 'Close')}
          </Button>
        </div>
      }
    >
      {/* Metadata Strip */}
      <div className="bg-subtle/60 border-b border-border px-5 py-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="min-w-0">
          <div className="text-ink-muted">{t(locale, 'المورد / المخزن', 'Supplier')}</div>
          <div className="font-medium text-ink-primary mt-0.5 truncate">
            <BidiText text={livePurchase.supplierName} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-ink-muted">{t(locale, 'التاريخ والوقت', 'Date & Time')}</div>
          <div className="font-medium text-ink-primary mt-0.5 ps-num">{formattedCreatedAt}</div>
        </div>
        <div className="min-w-0">
          <div className="text-ink-muted">{t(locale, 'سُجّلت بواسطة', 'Recorded By')}</div>
          <div className="font-medium text-ink-primary mt-0.5 truncate">
            <BidiText text={livePurchase.createdByUserName} />
          </div>
        </div>
        {livePurchase.remainingAmount > 0 && livePurchase.dueDate && (
          <div className="min-w-0">
            <div className="text-warning font-medium">{t(locale, 'تاريخ الاستحقاق', 'Due Date')}</div>
            <div className="mt-0.5">
              <span className="ps-stamp bg-warning-soft border-warning-border text-warning">
                {livePurchase.dueDate}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Supplied Products */}
      <div className="px-5 py-2.5 bg-surface border-b border-border flex items-center justify-between text-xs font-semibold text-ink-secondary">
        <span>{t(locale, 'الأصناف المورّدة', 'Supplied Items')}</span>
        <span className="ps-stamp">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-ink-muted">
          {t(locale, 'لا توجد أصناف مسجلة في هذه الفاتورة.', 'No items recorded in this invoice.')}
        </div>
      ) : (
        <div className="divide-y divide-border bg-surface">
          {items.map((item, idx) => {
            const totalBoxes = (item.receivedBoxes || 0) + (item.bonusBoxes || 0);
            const profitPerBox = roundMoney(
              Math.max(0, (item.publicPricePerBox || 0) - (item.netCostPerBox || 0))
            );
            return (
              <div key={item.id || `${item.productId}-${idx}`} className="px-5 py-3.5 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-[15px] font-semibold text-ink-primary leading-snug min-w-0 flex-1">
                    <BidiText text={item.productName} />
                  </div>
                  {canSeeCostAnalytics && (
                    <div className="text-end shrink-0 ps-num font-semibold text-sm text-ink-primary">
                      {formatMoney(item.lineTotalCost, locale)}{' '}
                      <span className="text-xs font-normal text-ink-muted">{currencyLabel}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary ps-num">
                  <span className="font-medium text-ink-primary">
                    {t(locale, 'المستلم:', 'Received:')} {item.receivedBoxes}{' '}
                    {t(locale, 'علبة', 'box')}
                    {item.orderedBoxes > item.receivedBoxes
                      ? ` / ${item.orderedBoxes} ${t(locale, 'مطلوب', 'ordered')}`
                      : ''}
                  </span>
                  {item.bonusBoxes > 0 && (
                    <Badge tone="success">
                      +{item.bonusBoxes} {t(locale, 'بونص', 'bonus')}
                    </Badge>
                  )}
                  <span>
                    {t(locale, 'إجمالي الداخل:', 'Stock in:')} {totalBoxes} {t(locale, 'علبة', 'box')}
                  </span>
                  <span>
                    {t(locale, 'الجمهور:', 'Public:')} {formatMoney(item.publicPricePerBox, locale)}{' '}
                    {currencyLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="ps-stamp">LOT {item.batchNumber}</span>
                  <span className="ps-stamp">EXP {item.expiryDate}</span>
                </div>

                {canSeeCostAnalytics && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ps-num pt-0.5">
                    <span className="text-ink-muted">
                      {t(locale, 'خصم الصيدلي:', 'Disc:')}{' '}
                      <bdi dir="ltr" className="text-ink-primary font-medium">
                        {item.pharmacistDiscountPct}%
                      </bdi>
                    </span>
                    {item.extraDiscountPct > 0 && (
                      <span className="text-ink-muted">
                        {t(locale, 'إضافي:', 'Extra:')}{' '}
                        <bdi dir="ltr" className="text-ink-primary font-medium">
                          {item.extraDiscountPct}%
                        </bdi>
                      </span>
                    )}
                    <span className="text-primary font-medium">
                      {t(locale, 'صافي العلبة:', 'Net/box:')}{' '}
                      {formatMoney(item.netCostPerBox, locale)} {currencyLabel}
                    </span>
                    <span className="text-success font-medium">
                      {t(locale, 'ربح متوقع/علبة:', 'Est. profit/box:')}{' '}
                      {formatMoney(profitPerBox, locale)} {currencyLabel}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Settlement Summary */}
      <div className="bg-subtle/60 border-t border-border px-5 py-4 space-y-2 text-sm ps-num">
        <div className="border-b border-dashed border-border-strong pb-2.5 flex items-baseline justify-between gap-2">
          <span className="font-semibold text-ink-primary">
            {t(locale, 'إجمالي الفاتورة', 'Invoice Total')}
          </span>
          <span className="text-xl font-bold text-primary leading-none">
            {formatMoney(livePurchase.subtotalCost, locale)}{' '}
            <span className="text-xs font-medium text-ink-muted">{currencyLabel}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
          <span className="text-success">
            {t(locale, 'المسدد:', 'Paid:')} {formatMoney(livePurchase.paidAmount, locale)}{' '}
            {currencyLabel}
          </span>
          <span className={livePurchase.remainingAmount > 0 ? 'text-warning' : 'text-ink-muted'}>
            {t(locale, 'المتبقي آجل للمورد:', 'Remaining Credit:')}{' '}
            {formatMoney(livePurchase.remainingAmount, locale)} {currencyLabel}
          </span>
        </div>
      </div>
    </Modal>
  );
};
