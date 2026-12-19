import { getBaseUnitsPerBox, type Product, type UnitType } from '@pharma/shared-domain';

export type Locale = 'ar' | 'en';

export function t<T extends string>(locale: Locale, ar: T, en: string): string {
  return locale === 'en' ? en : ar;
}

export function formatMoney(value: number, locale: Locale = 'ar'): string {
  const safe = Number.isFinite(value) ? value : 0;
  const hasDecimals = Math.abs(safe % 1) > 0.001;
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatUnitForLocale(unit: UnitType, locale: Locale): string {
  if (locale === 'en') {
    if (unit === 'BOX') return 'Box';
    if (unit === 'STRIP') return 'Strip';
    return 'Pc';
  }
  if (unit === 'BOX') return 'علبة';
  if (unit === 'STRIP') return 'شريط';
  return 'قرص';
}

export function formatStockForLocale(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>,
  totalBaseUnits: number,
  locale: Locale
): string {
  const basePerBox = Math.max(1, getBaseUnitsPerBox(product));
  const safeTotal = Math.max(0, Math.floor(totalBaseUnits));
  const boxes = Math.floor(safeTotal / basePerBox);
  const remAfterBox = safeTotal % basePerBox;
  const piecesPerStrip = Math.max(1, product.piecesPerStrip || 1);
  const strips = product.stripsPerBox > 1 ? Math.floor(remAfterBox / piecesPerStrip) : 0;
  const pieces = product.stripsPerBox > 1 ? remAfterBox % piecesPerStrip : remAfterBox;

  if (locale === 'en') {
    const parts: string[] = [];
    if (boxes > 0) parts.push(`${boxes} ${boxes === 1 ? 'box' : 'boxes'}`);
    if (strips > 0) parts.push(`${strips} ${strips === 1 ? 'strip' : 'strips'}`);
    if (pieces > 0) parts.push(`${pieces} ${pieces === 1 ? 'pc' : 'pcs'}`);
    return parts.length > 0 ? parts.join(' & ') : '0 boxes';
  }

  const parts: string[] = [];
  if (boxes === 1) parts.push('علبة');
  else if (boxes === 2) parts.push('علبتان');
  else if (boxes >= 3 && boxes <= 10) parts.push(`${boxes} علب`);
  else if (boxes > 10) parts.push(`${boxes} علبة`);

  if (strips === 1) parts.push('شريط');
  else if (strips === 2) parts.push('شريطان');
  else if (strips >= 3 && strips <= 10) parts.push(`${strips} شرائط`);
  else if (strips > 10) parts.push(`${strips} شريط`);

  if (pieces === 1) parts.push('قرص');
  else if (pieces === 2) parts.push('قرصان');
  else if (pieces >= 3 && pieces <= 10) parts.push(`${pieces} أقراص`);
  else if (pieces > 10) parts.push(`${pieces} قرص`);

  return parts.length > 0 ? parts.join(' و ') : '0 علبة';
}

export function cleanPharmacyDisplayName(name: string | undefined, isDemo: boolean | undefined, locale: Locale): string {
  if (!name) return '';
  if (!isDemo) return name;
  // Avoid duplicating "(نسخة تجريبية)" next to the explicit Demo badge
  const stripped = name.replace(/\s*\(نسخة تجريبية\)\s*/g, '').trim();
  return stripped || (locale === 'en' ? 'Demo Pharmacy' : 'صيدلية تجريبية');
}

export function cleanRoleSuffix(userName: string | undefined, roleLabel: string): string {
  if (!userName) return roleLabel;
  if (
    userName.includes('المالك') ||
    userName.includes('مدير') ||
    userName.includes('كاشير') ||
    userName.includes('موظف')
  ) {
    return '';
  }
  return roleLabel;
}
