import type {
  AppUser,
  AuditLogEntry,
  PaymentMethod,
  PurchaseInvoice,
  SaleInvoice,
  StockAdjustment,
  UserRole,
  UserStatus,
} from '../entities/types.js';
import { getMemberStatus, normalizeRole } from '../permissions/RolePermissions.js';
import { roundMoney } from '../value-objects/UnitConversion.js';

export const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, { ar: string; en: string }>> = {
  CASH: { ar: 'نقدي', en: 'Cash' },
  INSTAPAY: { ar: 'إنستاباي (InstaPay)', en: 'InstaPay' },
  WALLET: { ar: 'محفظة إلكترونية / فودافون كاش', en: 'Mobile Wallet / Vodafone Cash' },
  CARD: { ar: 'بطاقة بنكية / فيزا', en: 'Bank Card / Visa' },
};

export function getPaymentMethodLabel(method: PaymentMethod, locale: 'ar' | 'en' = 'ar'): string {
  return PAYMENT_METHOD_LABELS[method]?.[locale] ?? method;
}

export interface PaymentBreakdownMap {
  CASH: number;
  INSTAPAY: number;
  WALLET: number;
  CARD: number;
}

export interface EmployeeAccountabilityRow {
  userId: string;
  userName: string;
  role: UserRole;
  status: UserStatus;
  isHistoricalOnly: boolean;
  completedSalesCount: number;
  completedSalesTotal: number;
  completedNetProfit: number;
  returnedSalesCount: number;
  returnedSalesTotal: number;
  voidedSalesCount: number;
  voidedSalesTotal: number;
  paymentBreakdown: PaymentBreakdownMap;
  purchasesCount: number;
  stockAdjustmentsCount: number;
  auditActionsCount: number;
  lastActivityAt: string | null;
}

export interface EmployeeAccountabilityReport {
  employees: EmployeeAccountabilityRow[];
  totals: {
    completedSalesCount: number;
    completedSalesTotal: number;
    completedNetProfit: number;
    returnedSalesCount: number;
    returnedSalesTotal: number;
    voidedSalesCount: number;
    voidedSalesTotal: number;
    paymentBreakdown: PaymentBreakdownMap;
    purchasesCount: number;
    stockAdjustmentsCount: number;
  };
}

function emptyBreakdown(): PaymentBreakdownMap {
  return { CASH: 0, INSTAPAY: 0, WALLET: 0, CARD: 0 };
}

function inDateRange(iso: string, fromDateIso?: string, toDateIso?: string): boolean {
  if (!iso) return false;
  const day = iso.slice(0, 10);
  if (fromDateIso && day < fromDateIso.slice(0, 10)) return false;
  if (toDateIso && day > toDateIso.slice(0, 10)) return false;
  return true;
}

export function computeEmployeeAccountabilityReport(params: {
  users: AppUser[];
  sales: SaleInvoice[];
  purchases: PurchaseInvoice[];
  adjustments: StockAdjustment[];
  auditLogs: AuditLogEntry[];
  fromDateIso?: string;
  toDateIso?: string;
}): EmployeeAccountabilityReport {
  const { users, sales, purchases, adjustments, auditLogs, fromDateIso, toDateIso } = params;
  const rowsByUser = new Map<string, EmployeeAccountabilityRow>();

  const touchActivity = (row: EmployeeAccountabilityRow, iso: string | undefined) => {
    if (!iso) return;
    if (!row.lastActivityAt || iso > row.lastActivityAt) {
      row.lastActivityAt = iso;
    }
  };

  const ensureRow = (userId: string, fallbackName: string): EmployeeAccountabilityRow => {
    const existing = rowsByUser.get(userId);
    if (existing) return existing;
    const row: EmployeeAccountabilityRow = {
      userId,
      userName: fallbackName || userId,
      role: 'STAFF',
      status: 'REMOVED',
      isHistoricalOnly: true,
      completedSalesCount: 0,
      completedSalesTotal: 0,
      completedNetProfit: 0,
      returnedSalesCount: 0,
      returnedSalesTotal: 0,
      voidedSalesCount: 0,
      voidedSalesTotal: 0,
      paymentBreakdown: emptyBreakdown(),
      purchasesCount: 0,
      stockAdjustmentsCount: 0,
      auditActionsCount: 0,
      lastActivityAt: null,
    };
    rowsByUser.set(userId, row);
    return row;
  };

  for (const u of users) {
    rowsByUser.set(u.id, {
      userId: u.id,
      userName: u.name,
      role: normalizeRole(u.role),
      status: getMemberStatus(u),
      isHistoricalOnly: false,
      completedSalesCount: 0,
      completedSalesTotal: 0,
      completedNetProfit: 0,
      returnedSalesCount: 0,
      returnedSalesTotal: 0,
      voidedSalesCount: 0,
      voidedSalesTotal: 0,
      paymentBreakdown: emptyBreakdown(),
      purchasesCount: 0,
      stockAdjustmentsCount: 0,
      auditActionsCount: 0,
      lastActivityAt: null,
    });
  }

  const totalBreakdown = emptyBreakdown();
  let totalCompletedCount = 0;
  let totalCompletedSales = 0;
  let totalCompletedProfit = 0;
  let totalReturnedCount = 0;
  let totalReturnedSales = 0;
  let totalVoidedCount = 0;
  let totalVoidedSales = 0;
  let totalPurchasesCount = 0;
  let totalAdjustmentsCount = 0;

  for (const sale of sales) {
    if (!inDateRange(sale.createdAt, fromDateIso, toDateIso)) continue;
    const row = ensureRow(sale.createdByUserId, sale.createdByUserName);
    touchActivity(row, sale.createdAt);

    if (sale.status === 'COMPLETED') {
      row.completedSalesCount += 1;
      row.completedSalesTotal = roundMoney(row.completedSalesTotal + sale.totalAmount);
      row.completedNetProfit = roundMoney(row.completedNetProfit + sale.netProfit);
      totalCompletedCount += 1;
      totalCompletedSales = roundMoney(totalCompletedSales + sale.totalAmount);
      totalCompletedProfit = roundMoney(totalCompletedProfit + sale.netProfit);
      for (const split of sale.payments ?? []) {
        row.paymentBreakdown[split.method] = roundMoney(
          (row.paymentBreakdown[split.method] ?? 0) + split.amount
        );
        totalBreakdown[split.method] = roundMoney(
          (totalBreakdown[split.method] ?? 0) + split.amount
        );
      }
    } else if (sale.status === 'RETURNED') {
      if (sale.parentSaleId) {
        // Negative return entry adjusts completed totals/payments
        row.completedSalesTotal = roundMoney(row.completedSalesTotal + sale.totalAmount);
        row.completedNetProfit = roundMoney(row.completedNetProfit + sale.netProfit);
        totalCompletedSales = roundMoney(totalCompletedSales + sale.totalAmount);
        totalCompletedProfit = roundMoney(totalCompletedProfit + sale.netProfit);
        for (const split of sale.payments ?? []) {
          row.paymentBreakdown[split.method] = roundMoney(
            (row.paymentBreakdown[split.method] ?? 0) + split.amount
          );
          totalBreakdown[split.method] = roundMoney(
            (totalBreakdown[split.method] ?? 0) + split.amount
          );
        }
      }
      row.returnedSalesCount += 1;
      row.returnedSalesTotal = roundMoney(row.returnedSalesTotal + Math.abs(sale.totalAmount));
      totalReturnedCount += 1;
      totalReturnedSales = roundMoney(totalReturnedSales + Math.abs(sale.totalAmount));
    } else if (sale.status === 'VOIDED') {
      row.voidedSalesCount += 1;
      row.voidedSalesTotal = roundMoney(row.voidedSalesTotal + Math.abs(sale.totalAmount));
      totalVoidedCount += 1;
      totalVoidedSales = roundMoney(totalVoidedSales + Math.abs(sale.totalAmount));
    }
  }

  for (const pur of purchases) {
    if (!inDateRange(pur.createdAt, fromDateIso, toDateIso)) continue;
    const row = ensureRow(pur.createdByUserId, pur.createdByUserName);
    row.purchasesCount += 1;
    totalPurchasesCount += 1;
    touchActivity(row, pur.createdAt);
  }

  for (const adj of adjustments) {
    if (!inDateRange(adj.createdAt, fromDateIso, toDateIso)) continue;
    const row = ensureRow(adj.createdByUserId, adj.createdByUserName);
    row.stockAdjustmentsCount += 1;
    totalAdjustmentsCount += 1;
    touchActivity(row, adj.createdAt);
  }

  for (const log of auditLogs) {
    if (log.actorType === 'SYSTEM') continue;
    if (!inDateRange(log.createdAt, fromDateIso, toDateIso)) continue;
    const row = ensureRow(log.userId, log.userName);
    row.auditActionsCount += 1;
    touchActivity(row, log.createdAt);
  }

  const employees = [...rowsByUser.values()].sort((a, b) => {
    if (b.completedSalesTotal !== a.completedSalesTotal) {
      return b.completedSalesTotal - a.completedSalesTotal;
    }
    if (a.role === 'OWNER' && b.role !== 'OWNER') return -1;
    if (b.role === 'OWNER' && a.role !== 'OWNER') return 1;
    return a.userName.localeCompare(b.userName);
  });

  return {
    employees,
    totals: {
      completedSalesCount: totalCompletedCount,
      completedSalesTotal: totalCompletedSales,
      completedNetProfit: totalCompletedProfit,
      returnedSalesCount: totalReturnedCount,
      returnedSalesTotal: totalReturnedSales,
      voidedSalesCount: totalVoidedCount,
      voidedSalesTotal: totalVoidedSales,
      paymentBreakdown: totalBreakdown,
      purchasesCount: totalPurchasesCount,
      stockAdjustmentsCount: totalAdjustmentsCount,
    },
  };
}
