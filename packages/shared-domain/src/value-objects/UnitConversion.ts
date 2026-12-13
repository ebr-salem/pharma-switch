import type { Product, UnitType } from '../entities/types.js';

/**
 * Pure Value Object & Domain Functions for Pharmaceutical Unit Fractioning (تجزئة العلبة).
 *
 * All inventory quantities are stored as INTEGER base units:
 *   1 Box   = stripsPerBox * piecesPerStrip (base units)
 *   1 Strip = piecesPerStrip (base units)
 *   1 Piece = 1 (base unit)
 *
 * Example (3-strip box, 10 tablets per strip):
 *   1 Box = 30 base units. Selling 1 strip deducts 10 base units -> leaves 20 base units (exact 2/3 box!).
 *   Zero floating-point drift ever!
 */
export function getBaseUnitsPerBox(product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>): number {
  const strips = Math.max(1, Math.floor(product.stripsPerBox || 1));
  const pieces = Math.max(1, Math.floor(product.piecesPerStrip || 1));
  return strips * pieces;
}

export function getUnitFactor(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>,
  unitType: UnitType
): number {
  const strips = Math.max(1, Math.floor(product.stripsPerBox || 1));
  const pieces = Math.max(1, Math.floor(product.piecesPerStrip || 1));

  switch (unitType) {
    case 'BOX':
      return strips * pieces;
    case 'STRIP':
      return pieces;
    case 'PIECE':
      return 1;
  }
}

export function toBaseUnits(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>,
  unitType: UnitType,
  quantity: number
): number {
  return Math.round(quantity * getUnitFactor(product, unitType));
}

export function getUnitPriceFromBoxPrice(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>,
  boxPrice: number,
  unitType: UnitType
): number {
  const basePerBox = getBaseUnitsPerBox(product);
  const factor = getUnitFactor(product, unitType);
  const raw = (boxPrice * factor) / basePerBox;
  return roundMoney(raw);
}

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function getAvailableUnitsForProduct(product: Product): { type: UnitType; label: string }[] {
  const units: { type: UnitType; label: string }[] = [{ type: 'BOX', label: 'علبة' }];
  if (product.allowStripSale && product.stripsPerBox > 1) {
    units.push({ type: 'STRIP', label: 'شريط' });
  }
  if (product.allowPieceSale && product.piecesPerStrip > 1) {
    units.push({ type: 'PIECE', label: 'قرص/قطعة' });
  }
  return units;
}

export function getUnitLabelArabic(unitType: UnitType): string {
  switch (unitType) {
    case 'BOX':
      return 'علبة';
    case 'STRIP':
      return 'شريط';
    case 'PIECE':
      return 'قرص';
  }
}

/**
 * Formats an integer base-unit count into natural Arabic pharmacist phrasing:
 * e.g. "5 علب و شريطين" or "علبة و شريط و 4 أقراص" or "نفد المخزون"
 */
export function formatStockArabic(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip' | 'allowStripSale' | 'allowPieceSale'>,
  totalBaseUnits: number
): string {
  if (totalBaseUnits <= 0) {
    return 'نفد المخزون (0)';
  }

  const basePerBox = getBaseUnitsPerBox(product);
  const piecesPerStrip = Math.max(1, Math.floor(product.piecesPerStrip || 1));

  const boxes = Math.floor(totalBaseUnits / basePerBox);
  const remAfterBox = totalBaseUnits % basePerBox;
  const strips = product.stripsPerBox > 1 ? Math.floor(remAfterBox / piecesPerStrip) : 0;
  const pieces =
    product.stripsPerBox > 1
      ? remAfterBox % piecesPerStrip
      : remAfterBox;

  const parts: string[] = [];
  if (boxes > 0) {
    parts.push(boxes === 1 ? 'علبة' : boxes === 2 ? 'علبتان' : boxes <= 10 ? `${boxes} علب` : `${boxes} علبة`);
  }
  if (strips > 0) {
    parts.push(strips === 1 ? 'شريط' : strips === 2 ? 'شريطان' : strips <= 10 ? `${strips} شرائط` : `${strips} شريط`);
  }
  if (pieces > 0) {
    parts.push(pieces === 1 ? 'قرص' : pieces === 2 ? 'قرصان' : pieces <= 10 ? `${pieces} أقراص` : `${pieces} قرص`);
  }

  return parts.length > 0 ? parts.join(' و ') : '0';
}

export function baseUnitsToEquivalentBoxes(
  product: Pick<Product, 'stripsPerBox' | 'piecesPerStrip'>,
  totalBaseUnits: number
): number {
  const basePerBox = getBaseUnitsPerBox(product);
  return Math.round((totalBaseUnits / basePerBox) * 100) / 100;
}
