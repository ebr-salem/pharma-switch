import {
  canViewTeamManagement,
  hasPermission,
  type AppUser,
  type SaleInvoice,
} from '@pharma/shared-domain';
import type { PharmacySnapshot } from '../../domain/repositories/IPharmacyRepository.js';

export function sanitizeUserForClient(user: AppUser, isDemoPharmacy = false): AppUser {
  const copy: AppUser = { ...user };
  if (!isDemoPharmacy) {
    delete copy.pinCode;
  }
  return copy;
}

function redactSaleFinancials(sale: SaleInvoice): SaleInvoice {
  return {
    ...sale,
    totalCogs: 0,
    netProfit: 0,
    items: (sale.items ?? []).map((item) => ({
      ...item,
      unitNetCost: 0,
      lineProfit: 0,
      allocations: (item.allocations ?? []).map((alloc) => ({
        ...alloc,
        netCostPerBox: 0,
      })),
    })),
  };
}

/**
 * Enforces server-side read scoping and financial redaction on snapshots delivered to clients.
 */
export function scopeSnapshotForViewer(
  snapshot: PharmacySnapshot,
  viewer: AppUser,
  sessionMode: 'TERMINAL' | 'PERSONAL'
): PharmacySnapshot {
  const isDemo = Boolean(snapshot.pharmacy.isDemo);
  const canViewTeam = canViewTeamManagement(viewer);
  const canViewAllSales = hasPermission(viewer, 'SALES_VIEW_ALL');
  const canViewProfit = hasPermission(viewer, 'VIEW_PROFIT_NUMBERS');
  const canCreatePurchases = hasPermission(viewer, 'PURCHASE_CREATE');
  const canViewAllAudit = hasPermission(viewer, 'AUDIT_VIEW_ALL');

  const users = (snapshot.users ?? []).map((u) => {
    const clean = sanitizeUserForClient(u, isDemo);
    if (sessionMode === 'PERSONAL' && !canViewTeam && u.id !== viewer.id) {
      delete clean.pinVerifier;
      delete clean.permissionOverrides;
    }
    return clean;
  });

  let sales = snapshot.sales ?? [];
  if (!canViewAllSales) {
    sales = sales.filter((s) => s.createdByUserId === viewer.id);
  }
  if (!canViewProfit) {
    sales = sales.map(redactSaleFinancials);
  }

  let purchases = snapshot.purchases ?? [];
  let batches = snapshot.batches ?? [];
  if (!canViewProfit && !canCreatePurchases) {
    purchases = [];
    batches = batches.map((b) => ({
      ...b,
      purchasePricePerBox: 0,
      netCostPerBox: 0,
    }));
  }

  let auditLogs = snapshot.auditLogs ?? [];
  if (!canViewAllAudit) {
    auditLogs = auditLogs.filter((log) => log.userId === viewer.id && log.actorType !== 'SYSTEM');
  }

  return {
    ...snapshot,
    users,
    sales,
    purchases,
    batches,
    auditLogs,
  };
}
