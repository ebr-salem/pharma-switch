import { roundMoney } from '../value-objects/UnitConversion.js';

export interface PurchaseLineInput {
  receivedBoxes: number;          // الكمية المستلمة المدفوعة (بدون البونص)
  bonusBoxes: number;             // البونص المجاني (علب مجانية)
  publicPricePerBox: number;      // سعر بيع الجمهور للعلبة
  pharmacistDiscountPct: number;  // خصم الصيدلي الأساسي % (مثلاً 20%)
  extraDiscountPct?: number;      // خصم نقدي/إضافي % (مثلاً 2%)
}

export interface PurchaseLineCalculation {
  unitInvoiceCost: number;        // سعر العلبة في الفاتورة قبل البونص
  lineTotalCost: number;          // إجمالي المبلغ الفعلي المدفوع للسطر
  totalBoxesEnteredStock: number; // إجمالي العلب الداخلة للمخزن (المشتراة + البونص)
  netCostPerBox: number;          // صافي تكلفة العلبة الحقيقي بعد البونص والخصم
  expectedProfitPerBox: number;   // صافي ربح العلبة المتوقع
  realProfitMarginPct: number;    // نسبة هامش الربح الفعلية %
}

/**
 * Calculates true net unit cost after pharmacist discount %, extra cash discount %, and free bonus boxes.
 * Solves one of the biggest profit leaks in independent Egyptian pharmacies!
 */
export function calculatePurchaseLineCost(input: PurchaseLineInput): PurchaseLineCalculation {
  const received = Math.max(0, input.receivedBoxes);
  const bonus = Math.max(0, input.bonusBoxes);
  const pubPrice = Math.max(0, input.publicPricePerBox);
  const pharmDisc = Math.min(100, Math.max(0, input.pharmacistDiscountPct));
  const extraDisc = Math.min(100, Math.max(0, input.extraDiscountPct ?? 0));

  const afterPharmDisc = pubPrice * (1 - pharmDisc / 100);
  const unitInvoiceCost = roundMoney(afterPharmDisc * (1 - extraDisc / 100));
  const lineTotalCost = roundMoney(unitInvoiceCost * received);
  const totalBoxesEnteredStock = received + bonus;

  const netCostPerBox =
    totalBoxesEnteredStock > 0
      ? roundMoney(lineTotalCost / totalBoxesEnteredStock)
      : unitInvoiceCost;

  const expectedProfitPerBox = roundMoney(pubPrice - netCostPerBox);
  const realProfitMarginPct =
    pubPrice > 0 ? roundMoney((expectedProfitPerBox / pubPrice) * 100) : 0;

  return {
    unitInvoiceCost,
    lineTotalCost,
    totalBoxesEnteredStock,
    netCostPerBox,
    expectedProfitPerBox,
    realProfitMarginPct,
  };
}
