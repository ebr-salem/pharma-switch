import type { SaleInvoice } from '../entities/types.js';

const SALE_RECEIPT_PATTERN = /^S-(\d+)$/i;

export function parseSaleReceiptSeq(receiptNumber: string | undefined | null): number | null {
  if (!receiptNumber) return null;
  const trimmed = receiptNumber.trim();
  const match = SALE_RECEIPT_PATTERN.exec(trimmed);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return parsed;
}

export function formatSaleReceiptNumber(seq: number): string {
  const safe = Number.isFinite(seq) ? Math.floor(seq) : 1001;
  return `S-${Math.max(1, safe)}`;
}

export function computeNextSaleReceiptSeq(
  sales: ReadonlyArray<Pick<SaleInvoice, 'receiptNumber'>>,
  minNextSeq = 1001
): number {
  let next = Math.max(1001, Math.floor(minNextSeq || 1001), 1001 + sales.length);
  for (const sale of sales) {
    const parsed = parseSaleReceiptSeq(sale.receiptNumber);
    if (parsed !== null && parsed + 1 > next) {
      next = parsed + 1;
    }
  }
  return next;
}

export function deduplicateChronologicalSaleReceipts(
  sales: ReadonlyArray<SaleInvoice>,
  minNextSeq = 1001
): {
  sales: SaleInvoice[];
  reassigned: Record<string, string>;
  nextSaleSeq: number;
} {
  const sorted = [...sales].sort((a, b) => {
    const timeCmp = (a.createdAt || '').localeCompare(b.createdAt || '');
    if (timeCmp !== 0) return timeCmp;
    return a.id.localeCompare(b.id);
  });

  const firstOwnerByReceipt = new Map<string, string>();
  const usedReceipts = new Set<string>();
  let maxSeq = Math.max(1000, Math.floor(minNextSeq || 1001) - 1);

  for (const sale of sorted) {
    const receipt = (sale.receiptNumber ?? '').trim();
    if (!receipt) continue;
    if (!firstOwnerByReceipt.has(receipt)) {
      firstOwnerByReceipt.set(receipt, sale.id);
      usedReceipts.add(receipt);
    }
    const parsed = parseSaleReceiptSeq(receipt);
    if (parsed !== null && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }

  const reassigned: Record<string, string> = {};
  const updatedSales: SaleInvoice[] = [];

  for (const sale of sorted) {
    const receipt = (sale.receiptNumber ?? '').trim();
    if (!receipt || firstOwnerByReceipt.get(receipt) !== sale.id) {
      maxSeq += 1;
      while (usedReceipts.has(formatSaleReceiptNumber(maxSeq))) {
        maxSeq += 1;
      }
      const newReceipt = formatSaleReceiptNumber(maxSeq);
      usedReceipts.add(newReceipt);
      reassigned[sale.id] = newReceipt;
      updatedSales.push({
        ...sale,
        receiptNumber: newReceipt,
      });
    } else {
      updatedSales.push(receipt === sale.receiptNumber ? sale : { ...sale, receiptNumber: receipt });
    }
  }

  const nextSaleSeq = computeNextSaleReceiptSeq(updatedSales, Math.max(minNextSeq, maxSeq + 1));
  return { sales: updatedSales, reassigned, nextSaleSeq };
}
