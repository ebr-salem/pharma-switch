import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Gift,
  Receipt,
  RotateCcw,
  Truck,
  X,
} from 'lucide-react';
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

  useEffect(() => {
    if (!sale) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (confirmMode) {
          setConfirmMode(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sale, confirmMode, onClose]);

  if (!sale || !liveSale || typeof document === 'undefined') return null;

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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-invoice-details-title"
      data-testid="sale-invoice-details-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ps-modal-backdrop fixed inset-0 z-[70] bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="ps-modal-panel bg-white w-full sm:max-w-2xl rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="bg-ps-dark text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Receipt className="w-4 h-4 text-brand-400 shrink-0" />
            <h3 id="sale-invoice-details-title" className="font-extrabold text-sm">
              {t(locale, 'تفاصيل فاتورة البيع', 'Sale Invoice Details')}
            </h3>
            <span className="ps-stamp-dark font-bold">{liveSale.receiptNumber}</span>
            {liveSale.status === 'COMPLETED' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-900/70 text-emerald-100 border border-emerald-500/50 text-[10px] font-extrabold">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{t(locale, 'مكتملة', 'Completed')}</span>
              </span>
            ) : liveSale.status === 'RETURNED' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-900/70 text-amber-100 border border-amber-500/50 text-[10px] font-extrabold">
                <RotateCcw className="w-3 h-3 shrink-0" />
                <span>{t(locale, 'مرتجع عميل', 'Returned')}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-900/80 text-red-100 border border-red-500/60 text-[10px] font-extrabold">
                <Ban className="w-3 h-3 shrink-0" />
                <span>{t(locale, 'ملغاة', 'Voided')}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'إغلاق', 'Close')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="h-1 bg-brand-600 w-full shrink-0" aria-hidden="true" />

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 min-h-0">
          {/* Status Audit Alert Strip */}
          {liveSale.status !== 'COMPLETED' && (
            <div
              className={`px-4 sm:px-5 py-2.5 border-b flex items-start gap-2 text-xs font-bold ${
                liveSale.status === 'RETURNED'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-red-50 border-red-200 text-red-950'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  liveSale.status === 'RETURNED' ? 'text-amber-700' : 'text-red-700'
                }`}
              />
              <div className="space-y-0.5 min-w-0">
                <div>
                  {liveSale.status === 'RETURNED'
                    ? t(
                        locale,
                        'تم تسجيل مرتجع عميل لهذه الفاتورة وإعادة الكميات للتشغيلات تلقائياً.',
                        'This invoice was returned by the customer and stock was restored to batches.'
                      )
                    : t(
                        locale,
                        'تم إلغاء هذه الفاتورة نهائياً وإعادة الكميات للتشغيلات تلقائياً.',
                        'This invoice was voided and stock was restored to batches.'
                      )}
                </div>
                {(liveSale.statusChangedByUserName || formattedChangedAt) && (
                  <div className="text-[11px] font-semibold opacity-90 flex flex-wrap items-center gap-x-2">
                    {liveSale.statusChangedByUserName && (
                      <span>
                        {t(locale, 'بواسطة:', 'By:')}{' '}
                        <BidiText text={liveSale.statusChangedByUserName} />
                      </span>
                    )}
                    {formattedChangedAt && (
                      <span className="ps-num">• {formattedChangedAt}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Invoice Metadata Strip */}
          <div className="bg-ps-recessed border-b border-ps-border px-4 sm:px-5 py-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-ps-muted">
                  {t(locale, 'التاريخ والوقت', 'Date & Time')}
                </div>
                <div className="font-extrabold text-ps-navy mt-0.5 ps-num">
                  {formattedCreatedAt}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-ps-muted">
                  {t(locale, 'البائع / الكاشير', 'Cashier / Seller')}
                </div>
                <div className="font-extrabold text-ps-navy mt-0.5 truncate">
                  <BidiText text={liveSale.createdByUserName} />
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-ps-muted">
                  {t(locale, 'إجمالي الأصناف', 'Total Items')}
                </div>
                <div className="font-extrabold text-ps-navy mt-0.5 ps-num">
                  {items.length} {t(locale, 'صنف', 'item(s)')} • {totalDispensedUnits}{' '}
                  {t(locale, 'وحدة مصروفة', 'dispensed')}
                </div>
              </div>
            </div>

            {liveSale.notes && liveSale.notes.trim() && (
              <div className="pt-2 border-t border-ps-border text-xs text-slate-700 font-semibold">
                <span className="text-ps-muted font-bold">
                  {t(locale, 'ملاحظات:', 'Notes:')}{' '}
                </span>
                <BidiText text={liveSale.notes} />
              </div>
            )}
          </div>

          {/* Sold Products List Header */}
          <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-ps-border flex items-center justify-between gap-2 text-xs font-extrabold text-ps-navy">
            <span>{t(locale, 'الأصناف المباعة في الفاتورة', 'Products Sold')}</span>
            <span className="ps-stamp font-bold">{items.length}</span>
          </div>

          {/* Sold Products Flat Rows */}
          {items.length === 0 ? (
            <div className="px-4 sm:px-5 py-8 text-center text-xs font-semibold text-ps-muted">
              {t(locale, 'لا توجد أصناف مسجلة داخل هذه الفاتورة.', 'No items recorded in this invoice.')}
            </div>
          ) : (
            <div className="divide-y divide-ps-border bg-white">
              {items.map((item, idx) => {
                const product = productsById.get(item.productId);
                const allocations = item.allocations ?? [];
                const unitLabel = formatUnitForLocale(item.unitType, locale);
                const itemCogs = roundMoney(item.unitNetCost * item.unitQuantity);
                return (
                  <div key={item.id || `${item.productId}-${idx}`} className="px-4 sm:px-5 py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <span className="ps-stamp bg-ps-dark text-white border-ps-dark font-bold shrink-0 mt-0.5">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="font-extrabold text-sm text-ps-navy leading-snug">
                            <BidiText text={item.productName} />
                          </div>
                          {product?.activeIngredient && (
                            <div dir="auto" className="text-[11px] font-semibold text-ps-muted truncate">
                              {product.activeIngredient}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-end shrink-0 ps-num">
                        <div className="font-black text-sm sm:text-base text-ps-navy">
                          {formatMoney(item.lineTotal, locale)}{' '}
                          <span className="text-[11px] font-bold text-ps-muted">
                            {currencyLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quantity / Unit / Price / Discount Row */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold ps-num">
                      <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 font-extrabold">
                        {item.unitQuantity} {unitLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-ps-recessed text-ps-navy border border-ps-border">
                        {t(locale, 'سعر الوحدة:', 'Unit:')} {formatMoney(item.unitPrice, locale)}{' '}
                        {currencyLabel}
                      </span>
                      {item.discountAmount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-300 font-extrabold">
                          {t(locale, 'خصم:', 'Disc:')} -{formatMoney(item.discountAmount, locale)}{' '}
                          {currencyLabel}
                        </span>
                      )}
                    </div>

                    {/* FEFO Batch Allocations & Barcode Stamps */}
                    {(allocations.length > 0 || product?.barcode) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {allocations.map((alloc, aIdx) => (
                          <React.Fragment key={`${item.id}-alloc-${alloc.batchId}-${aIdx}`}>
                            <span className="ps-stamp">
                              LOT {alloc.batchNumber}
                            </span>
                            <span className="ps-stamp">
                              EXP {alloc.expiryDate}
                            </span>
                            {allocations.length > 1 && (
                              <span className="text-[11px] font-semibold text-ps-muted ps-num">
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
                          <span className="ps-stamp text-ps-muted">{product.barcode}</span>
                        )}
                      </div>
                    )}

                    {/* Owner-only Cost & Profit Breakdown */}
                    {canSeeProfit && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold ps-num pt-0.5">
                        <span className="text-ps-muted">
                          {t(locale, 'التكلفة:', 'Cost:')}{' '}
                          <span className="text-ps-navy">
                            {formatMoney(itemCogs, locale)} {currencyLabel}
                          </span>
                        </span>
                        <span className="text-emerald-800 font-extrabold">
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

          {/* Financial Summary, Payment Splits & Profit */}
          <div className="bg-ps-recessed border-t border-ps-border px-4 sm:px-5 py-3.5 space-y-2.5 text-xs ps-num">
            <div className="flex items-center justify-between gap-2 font-bold text-slate-700">
              <span>{t(locale, 'الإجمالي قبل الخصم:', 'Subtotal:')}</span>
              <span className="text-ps-navy font-extrabold">
                {formatMoney(subtotal, locale)} {currencyLabel}
              </span>
            </div>

            {discountTotal > 0 && (
              <div className="flex items-center justify-between gap-2 font-extrabold text-amber-800">
                <span>{t(locale, 'إجمالي الخصم:', 'Total Discount:')}</span>
                <span>
                  -{formatMoney(discountTotal, locale)} {currencyLabel}
                </span>
              </div>
            )}

            <div className="border-t border-dashed border-ps-strong pt-2.5 flex items-baseline justify-between gap-2">
              <span className="text-sm font-extrabold text-ps-navy">
                {t(locale, 'صافي الفاتورة النهائي:', 'Final Total:')}
              </span>
              <span className="text-xl sm:text-2xl font-black text-brand-800 leading-none">
                {formatMoney(liveSale.totalAmount, locale)}{' '}
                <span className="text-xs font-extrabold text-ps-muted">{currencyLabel}</span>
              </span>
            </div>

            {canSeePayments && (liveSale.payments ?? []).length > 0 && (
              <div className="pt-2 border-t border-ps-border flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-ps-muted me-1">
                  {t(locale, 'طرق الدفع:', 'Payments:')}
                </span>
                {(liveSale.payments ?? []).map((p, idx) => (
                  <span
                    key={`${liveSale.id}-pay-${idx}`}
                    className="px-2 py-0.5 rounded bg-white text-brand-900 border border-brand-200 text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{getPaymentMethodLabel(p.method, locale)}:</span>
                    <span>
                      {formatMoney(p.amount, locale)} {currencyLabel}
                    </span>
                  </span>
                ))}
              </div>
            )}

            {canSeeProfit && (
              <div className="pt-2 border-t border-ps-border flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-ps-muted font-bold">
                  {t(locale, 'تكلفة البضاعة الفعلية (COGS):', 'True COGS:')}{' '}
                  <strong className="text-ps-navy">
                    {formatMoney(liveSale.totalCogs, locale)} {currencyLabel}
                  </strong>
                </span>
                <span className="text-emerald-800 font-black">
                  {t(locale, 'صافي الربح الفعلي:', 'Net Profit:')}{' '}
                  {formatMoney(liveSale.netProfit, locale)} {currencyLabel} (
                  <bdi dir="ltr">{marginPct}%</bdi>)
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-white border-t border-ps-border px-4 sm:px-5 py-3 safe-sheet-bottom sm:pb-3 shrink-0">
          {confirmMode ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div
                className={`text-xs font-extrabold ${
                  confirmMode === 'VOID' ? 'text-red-800' : 'text-amber-900'
                }`}
              >
                {confirmMode === 'VOID'
                  ? t(
                      locale,
                      `تأكيد إلغاء الفاتورة ${liveSale.receiptNumber} نهائياً وإعادة الرصيد للمخزن؟`,
                      `Void invoice ${liveSale.receiptNumber} and restore stock?`
                    )
                  : t(
                      locale,
                      `تأكيد تسجيل مرتجع عميل للفاتورة ${liveSale.receiptNumber}؟`,
                      `Record customer return for invoice ${liveSale.receiptNumber}?`
                    )}
              </div>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmMode(null)}
                  className="ps-btn-secondary min-h-[40px] px-3.5 py-2 text-xs"
                >
                  {t(locale, 'تراجع', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmStatusAction()}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-white text-xs font-extrabold transition-colors disabled:opacity-50 ${
                    confirmMode === 'VOID'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {submitting
                    ? t(locale, 'جاري التنفيذ...', 'Processing...')
                    : confirmMode === 'VOID'
                      ? t(locale, 'تأكيد الإلغاء', 'Confirm Void')
                      : t(locale, 'تأكيد المرتجع', 'Confirm Return')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {liveSale.status === 'COMPLETED' && canReturn && (
                  <button
                    type="button"
                    onClick={() => setConfirmMode('RETURN')}
                    className="min-h-[40px] px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(locale, 'مرتجع عميل', 'Customer Return')}</span>
                  </button>
                )}
                {liveSale.status === 'COMPLETED' && canVoid && (
                  <button
                    type="button"
                    onClick={() => setConfirmMode('VOID')}
                    className="min-h-[40px] px-3 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-300 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Ban className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(locale, 'إلغاء الفاتورة', 'Void Invoice')}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="ps-btn-secondary min-h-[40px] px-5 py-2 text-xs ms-auto"
              >
                {t(locale, 'إغلاق', 'Close')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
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

  useEffect(() => {
    if (!purchase) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [purchase, onClose]);

  if (!purchase || !livePurchase || typeof document === 'undefined') return null;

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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-invoice-details-title"
      data-testid="purchase-invoice-details-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ps-modal-backdrop fixed inset-0 z-[70] bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="ps-modal-panel bg-white w-full sm:max-w-2xl rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="bg-ps-dark text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Truck className="w-4 h-4 text-brand-400 shrink-0" />
            <h3 id="purchase-invoice-details-title" className="font-extrabold text-sm">
              {t(locale, 'تفاصيل فاتورة المشتريات', 'Purchase Invoice Details')}
            </h3>
            <span className="ps-stamp-dark font-bold">{livePurchase.invoiceNumber}</span>
            {isReturn ? (
              <span className="px-2 py-0.5 rounded bg-red-900/80 text-red-100 border border-red-500/60 text-[10px] font-extrabold">
                {t(locale, 'مرتجع مورد', 'Supplier Return')}
              </span>
            ) : isPartial ? (
              <span className="px-2 py-0.5 rounded bg-amber-900/70 text-amber-100 border border-amber-500/50 text-[10px] font-extrabold">
                {t(locale, 'استلام جزئي', 'Partial Receipt')}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-emerald-900/70 text-emerald-100 border border-emerald-500/50 text-[10px] font-extrabold">
                {t(locale, 'مستلمة بالكامل', 'Received Full')}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'إغلاق', 'Close')}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="h-1 bg-brand-600 w-full shrink-0" aria-hidden="true" />

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 min-h-0">
          {/* Metadata Strip */}
          <div className="bg-ps-recessed border-b border-ps-border px-4 sm:px-5 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-ps-muted">
                {t(locale, 'المورد / المخزن', 'Supplier')}
              </div>
              <div className="font-extrabold text-ps-navy mt-0.5 truncate">
                <BidiText text={livePurchase.supplierName} />
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-ps-muted">
                {t(locale, 'التاريخ والوقت', 'Date & Time')}
              </div>
              <div className="font-extrabold text-ps-navy mt-0.5 ps-num">
                {formattedCreatedAt}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-ps-muted">
                {t(locale, 'سُجّلت بواسطة', 'Recorded By')}
              </div>
              <div className="font-extrabold text-ps-navy mt-0.5 truncate">
                <BidiText text={livePurchase.createdByUserName} />
              </div>
            </div>
            {livePurchase.remainingAmount > 0 && livePurchase.dueDate && (
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-amber-800">
                  {t(locale, 'تاريخ الاستحقاق', 'Due Date')}
                </div>
                <div className="mt-0.5">
                  <span className="ps-stamp bg-amber-50 border-amber-300 text-amber-950 font-bold">
                    {livePurchase.dueDate}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Supplied Products List Header */}
          <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-ps-border flex items-center justify-between gap-2 text-xs font-extrabold text-ps-navy">
            <span>{t(locale, 'الأصناف المورّدة في الفاتورة', 'Supplied Items')}</span>
            <span className="ps-stamp font-bold">{items.length}</span>
          </div>

          {/* Supplied Products Flat Rows */}
          {items.length === 0 ? (
            <div className="px-4 sm:px-5 py-8 text-center text-xs font-semibold text-ps-muted">
              {t(locale, 'لا توجد أصناف مسجلة في هذه الفاتورة.', 'No items recorded in this invoice.')}
            </div>
          ) : (
            <div className="divide-y divide-ps-border bg-white">
              {items.map((item, idx) => {
                const totalBoxes = (item.receivedBoxes || 0) + (item.bonusBoxes || 0);
                const profitPerBox = roundMoney(
                  Math.max(0, (item.publicPricePerBox || 0) - (item.netCostPerBox || 0))
                );
                return (
                  <div key={item.id || `${item.productId}-${idx}`} className="px-4 sm:px-5 py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <span className="ps-stamp bg-ps-dark text-white border-ps-dark font-bold shrink-0 mt-0.5">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-extrabold text-sm text-ps-navy leading-snug">
                            <BidiText text={item.productName} />
                          </div>
                        </div>
                      </div>

                      {canSeeCostAnalytics && (
                        <div className="text-end shrink-0 ps-num">
                          <div className="font-black text-sm sm:text-base text-ps-navy">
                            {formatMoney(item.lineTotalCost, locale)}{' '}
                            <span className="text-[11px] font-bold text-ps-muted">
                              {currencyLabel}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Quantities, Bonus & Public Price */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold ps-num">
                      <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 font-extrabold">
                        {t(locale, 'المستلم:', 'Received:')} {item.receivedBoxes}{' '}
                        {t(locale, 'علبة', 'box')}
                        {item.orderedBoxes > item.receivedBoxes
                          ? ` / ${item.orderedBoxes} ${t(locale, 'مطلوب', 'ordered')}`
                          : ''}
                      </span>

                      {item.bonusBoxes > 0 && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-300 font-extrabold inline-flex items-center gap-1">
                          <Gift className="w-3 h-3 shrink-0" />
                          <span>
                            + {item.bonusBoxes} {t(locale, 'بونص مجاني', 'bonus free')}
                          </span>
                        </span>
                      )}

                      <span className="px-2 py-0.5 rounded bg-ps-recessed text-ps-navy border border-ps-border">
                        {t(locale, 'إجمالي الداخل للمخزن:', 'Total stock in:')} {totalBoxes}{' '}
                        {t(locale, 'علبة', 'box')}
                      </span>

                      <span className="px-2 py-0.5 rounded bg-ps-recessed text-ps-navy border border-ps-border">
                        {t(locale, 'سعر الجمهور:', 'Public:')}{' '}
                        {formatMoney(item.publicPricePerBox, locale)} {currencyLabel}
                      </span>
                    </div>

                    {/* Batch & Expiry Stamps */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="ps-stamp">LOT {item.batchNumber}</span>
                      <span className="ps-stamp">EXP {item.expiryDate}</span>
                    </div>

                    {/* Cost & Discount Analytics (RBAC-gated) */}
                    {canSeeCostAnalytics && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold ps-num pt-0.5">
                        <span className="text-ps-muted">
                          {t(locale, 'خصم الصيدلي:', 'Disc:')}{' '}
                          <bdi dir="ltr" className="text-ps-navy">
                            {item.pharmacistDiscountPct}%
                          </bdi>
                        </span>
                        {item.extraDiscountPct > 0 && (
                          <span className="text-ps-muted">
                            {t(locale, 'خصم إضافي:', 'Extra:')}{' '}
                            <bdi dir="ltr" className="text-ps-navy">
                              {item.extraDiscountPct}%
                            </bdi>
                          </span>
                        )}
                        <span className="text-ps-muted">
                          {t(locale, 'قبل البونص:', 'Before bonus:')}{' '}
                          <span className="text-ps-navy">
                            {formatMoney(item.unitInvoiceCost, locale)} {currencyLabel}
                          </span>
                        </span>
                        <span className="text-brand-800 font-extrabold">
                          {t(locale, 'صافي العلبة:', 'Net/box:')}{' '}
                          {formatMoney(item.netCostPerBox, locale)} {currencyLabel}
                        </span>
                        <span className="text-emerald-800 font-extrabold">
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
          <div className="bg-ps-recessed border-t border-ps-border px-4 sm:px-5 py-3.5 space-y-2.5 text-xs ps-num">
            <div className="border-b border-dashed border-ps-strong pb-2.5 flex items-baseline justify-between gap-2">
              <span className="text-sm font-extrabold text-ps-navy">
                {t(locale, 'إجمالي الفاتورة:', 'Invoice Total:')}
              </span>
              <span className="text-xl sm:text-2xl font-black text-brand-800 leading-none">
                {formatMoney(livePurchase.subtotalCost, locale)}{' '}
                <span className="text-xs font-extrabold text-ps-muted">{currencyLabel}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span className="text-emerald-800">
                {t(locale, 'المسدد:', 'Paid:')}{' '}
                {formatMoney(livePurchase.paidAmount, locale)} {currencyLabel}
              </span>
              <span
                className={
                  livePurchase.remainingAmount > 0
                    ? 'text-amber-800 font-extrabold'
                    : 'text-ps-muted'
                }
              >
                {t(locale, 'المتبقي آجل للمورد:', 'Remaining Credit:')}{' '}
                {formatMoney(livePurchase.remainingAmount, locale)} {currencyLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-white border-t border-ps-border px-4 sm:px-5 py-3 flex justify-end safe-sheet-bottom sm:pb-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="ps-btn-secondary min-h-[40px] px-5 py-2 text-xs"
          >
            {t(locale, 'إغلاق', 'Close')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
