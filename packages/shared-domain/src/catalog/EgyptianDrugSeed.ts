import type {
  AppUser,
  AuditLogEntry,
  Batch,
  PharmacyProfile,
  Product,
  PurchaseInvoice,
  SaleInvoice,
  Supplier,
} from '../entities/types.js';
import { getBaseUnitsPerBox } from '../value-objects/UnitConversion.js';
import { createPinVerifier } from '../security/PinCrypto.js';

export interface CatalogSeedTemplate {
  key: string;
  name: string;
  activeIngredient: string;
  manufacturer: string;
  category: string;
  barcode: string;
  stripsPerBox: number;
  piecesPerStrip: number;
  allowStripSale: boolean;
  allowPieceSale: boolean;
  defaultBoxSalePrice: number;
  reorderLevelBoxes: number;
}

export const EGYPTIAN_DRUG_TEMPLATES: CatalogSeedTemplate[] = [
  {
    key: 'panadol-extra',
    name: 'بنادول إكسترا - Panadol Extra',
    activeIngredient: 'Paracetamol 500mg + Caffeine 65mg',
    manufacturer: 'GSK / Haleon',
    category: 'مسكنات وخافض حرارة',
    barcode: '6221044001125',
    stripsPerBox: 2,
    piecesPerStrip: 12,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 92,
    reorderLevelBoxes: 5,
  },
  {
    key: 'augmentin-1g',
    name: 'أوجمنتين 1 جم - Augmentin 1g',
    activeIngredient: 'Amoxicillin 875mg + Clavulanic Acid 125mg',
    manufacturer: 'GSK',
    category: 'مضادات حيوية',
    barcode: '6221044223107',
    stripsPerBox: 2,
    piecesPerStrip: 7,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 176,
    reorderLevelBoxes: 4,
  },
  {
    key: 'cataflam-50',
    name: 'كتافلام 50 مجم - Cataflam 50mg',
    activeIngredient: 'Diclofenac Potassium 50mg',
    manufacturer: 'Novartis',
    category: 'مسكنات ومضادات التهاب',
    barcode: '6221018011402',
    stripsPerBox: 2,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: true,
    defaultBoxSalePrice: 86,
    reorderLevelBoxes: 5,
  },
  {
    key: 'antinal-caps',
    name: 'أنتينال كبسول - Antinal 200mg',
    activeIngredient: 'Nifuroxazide 200mg',
    manufacturer: 'Amoun Pharmaceutical',
    category: 'جهاز هضمي ومطهرات معوية',
    barcode: '6221007002311',
    stripsPerBox: 2,
    piecesPerStrip: 12,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 56,
    reorderLevelBoxes: 4,
  },
  {
    key: 'concor-5',
    name: 'كونكور 5 مجم - Concor 5mg',
    activeIngredient: 'Bisoprolol 5mg',
    manufacturer: 'Merck',
    category: 'ضغط وقلب وأمراض مزمنة',
    barcode: '6223001450228',
    stripsPerBox: 3,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 81,
    reorderLevelBoxes: 4,
  },
  {
    key: 'nexium-40',
    name: 'نيكسيوم 40 مجم - Nexium 40mg',
    activeIngredient: 'Esomeprazole 40mg',
    manufacturer: 'AstraZeneca',
    category: 'جهاز هضمي وحموضة',
    barcode: '6221123990142',
    stripsPerBox: 2,
    piecesPerStrip: 14,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 280,
    reorderLevelBoxes: 3,
  },
  {
    key: 'cetal-syrup',
    name: 'سيتال شراب أطفال - Cetal Syrup',
    activeIngredient: 'Paracetamol 250mg/5ml',
    manufacturer: 'EIPICO',
    category: 'أدوية أطفال',
    barcode: '6221001050189',
    stripsPerBox: 1,
    piecesPerStrip: 1,
    allowStripSale: false,
    allowPieceSale: false,
    defaultBoxSalePrice: 31,
    reorderLevelBoxes: 6,
  },
  {
    key: 'otrivin-adult',
    name: 'أوتريفين نقط كبار - Otrivin 0.1%',
    activeIngredient: 'Xylometazoline 0.1%',
    manufacturer: 'Haleon',
    category: 'برد وأنف وأذن',
    barcode: '6221018440912',
    stripsPerBox: 1,
    piecesPerStrip: 1,
    allowStripSale: false,
    allowPieceSale: false,
    defaultBoxSalePrice: 38,
    reorderLevelBoxes: 5,
  },
  {
    key: 'brufen-600',
    name: 'بروفين 600 مجم - Brufen 600mg',
    activeIngredient: 'Ibuprofen 600mg',
    manufacturer: 'Abbott / Kahira',
    category: 'مسكنات ومضادات التهاب',
    barcode: '6221004008811',
    stripsPerBox: 3,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: true,
    defaultBoxSalePrice: 78,
    reorderLevelBoxes: 4,
  },
  {
    key: 'amaryl-2',
    name: 'أماريل 2 مجم - Amaryl 2mg',
    activeIngredient: 'Glimepiride 2mg',
    manufacturer: 'Sanofi',
    category: 'سكر وأمراض مزمنة',
    barcode: '6221031005524',
    stripsPerBox: 3,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 87,
    reorderLevelBoxes: 3,
  },
  {
    key: 'congestal-tabs',
    name: 'كونجستال أقراص - Congestal',
    activeIngredient: 'Paracetamol + Chlorpheniramine + Pseudoephedrine',
    manufacturer: 'SIGMA',
    category: 'برد وأنفلونزا',
    barcode: '6221061001443',
    stripsPerBox: 2,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 44,
    reorderLevelBoxes: 8,
  },
  {
    key: 'milga-advance',
    name: 'ميلجا أدفانس - Milga Advance',
    activeIngredient: 'Benfotiamine + Pyridoxine + Cyanocobalamin',
    manufacturer: 'EVA Pharma',
    category: 'فيتامينات وأعصاب',
    barcode: '6221024009910',
    stripsPerBox: 3,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 111,
    reorderLevelBoxes: 4,
  },
  {
    key: 'panthenol-cream',
    name: 'بانثينول كريم 2% - Panthenol Cream',
    activeIngredient: 'Dexpanthenol 2%',
    manufacturer: 'Nile Pharma',
    category: 'عناية بالبشرة وتجميل OTC',
    barcode: '6221011004425',
    stripsPerBox: 1,
    piecesPerStrip: 1,
    allowStripSale: false,
    allowPieceSale: false,
    defaultBoxSalePrice: 42,
    reorderLevelBoxes: 5,
  },
  {
    key: 'zithromax-500',
    name: 'زيثروماكس 500 مجم - Zithromax 500mg',
    activeIngredient: 'Azithromycin 500mg',
    manufacturer: 'Pfizer',
    category: 'مضادات حيوية',
    barcode: '6221055003118',
    stripsPerBox: 1,
    piecesPerStrip: 3,
    allowStripSale: false,
    allowPieceSale: true,
    defaultBoxSalePrice: 135,
    reorderLevelBoxes: 3,
  },
];

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildCatalogProductsForPharmacy(pharmacyId: string, nowIso?: string): Product[] {
  const ts = nowIso ?? new Date().toISOString();
  return EGYPTIAN_DRUG_TEMPLATES.map((tpl) => ({
    id: `${pharmacyId}-prod-${tpl.key}`,
    pharmacyId,
    name: tpl.name,
    activeIngredient: tpl.activeIngredient,
    manufacturer: tpl.manufacturer,
    category: tpl.category,
    barcode: tpl.barcode,
    stripsPerBox: tpl.stripsPerBox,
    piecesPerStrip: tpl.piecesPerStrip,
    allowStripSale: tpl.allowStripSale,
    allowPieceSale: tpl.allowPieceSale,
    defaultBoxSalePrice: tpl.defaultBoxSalePrice,
    reorderLevelBoxes: tpl.reorderLevelBoxes,
    updatedAt: ts,
  }));
}

export interface DemoPharmacyDataset {
  pharmacy: PharmacyProfile;
  users: AppUser[];
  suppliers: Supplier[];
  products: Product[];
  batches: Batch[];
  purchases: PurchaseInvoice[];
  sales: SaleInvoice[];
  auditLogs: AuditLogEntry[];
}

/**
 * Builds a rich, realistic Demo Pharmacy dataset showcasing:
 * - Multi-unit fractioning (علبة / شريط / قرص)
 * - Two-price batches on the shelf ("أزمة التسعيرتين" on Panadol Extra: 76 EGP old batch vs 92 EGP new batch!)
 * - Near-expiry batch alert (Panthenol Cream expiring in 32 days)
 * - Automatically blocked expired batch (Zithromax expired 12 days ago)
 * - Low stock alerts (Cetal Syrup & Nexium below reorder threshold)
 * - Today's real sales with split payment (Cash + InstaPay) and net profit after bonus COGS
 */
export function buildDemoPharmacyDataset(pharmacyId = 'demo-pharmacy-eg', referenceDate = new Date()): DemoPharmacyDataset {
  const nowIso = referenceDate.toISOString();
  const pharmacy: PharmacyProfile = {
    id: pharmacyId,
    name: 'صيدلية الشفاء الجديدة (نسخة تجريبية)',
    phone: '01001234567',
    address: 'شارع الجمهورية - المنصورة',
    isDemo: true,
    createdAt: nowIso,
  };

  const ownerUser: AppUser = {
    id: `${pharmacyId}-user-owner`,
    pharmacyId,
    name: 'د. أحمد محمود (المالك)',
    username: 'owner',
    role: 'OWNER',
    pinCode: '1111',
    pinVerifier: createPinVerifier('1111', '01010101010101010101010101010101').pinVerifier,
    status: 'ACTIVE',
    active: true,
    createdAt: nowIso,
  };

  const staffUser: AppUser = {
    id: `${pharmacyId}-user-staff`,
    pharmacyId,
    name: 'د. سارة علي (مدير الصيدلية)',
    username: 'sara',
    role: 'ADMIN',
    pinCode: '2222',
    pinVerifier: createPinVerifier('2222', '02020202020202020202020202020202').pinVerifier,
    status: 'ACTIVE',
    active: true,
    createdAt: nowIso,
  };

  const assistantUser: AppUser = {
    id: `${pharmacyId}-user-cashier`,
    pharmacyId,
    name: 'محمد حسن (موظف كاشير)',
    username: 'mohamed',
    role: 'STAFF',
    pinCode: '3333',
    pinVerifier: createPinVerifier('3333', '03030303030303030303030303030303').pinVerifier,
    status: 'ACTIVE',
    active: true,
    createdAt: nowIso,
  };

  const suppliers: Supplier[] = [
    {
      id: `${pharmacyId}-sup-ibnsina`,
      pharmacyId,
      name: 'ابن سينا فارما (Ibnsina Pharma)',
      representativeName: 'أ. كريم طارق',
      phone: '01011223344',
      whatsapp: '201011223344',
      paymentTermsDays: 15,
      balanceDue: 3420,
      updatedAt: nowIso,
    },
    {
      id: `${pharmacyId}-sup-ucp`,
      pharmacyId,
      name: 'المتحدة للصيادلة (UCP)',
      representativeName: 'أ. مصطفى عادل',
      phone: '01223344556',
      whatsapp: '201223344556',
      paymentTermsDays: 30,
      balanceDue: 1850,
      updatedAt: nowIso,
    },
    {
      id: `${pharmacyId}-sup-overseas`,
      pharmacyId,
      name: 'فارما أوفرسيز (Pharma Overseas)',
      representativeName: 'أ. هاني سعيد',
      phone: '01112223334',
      whatsapp: '201112223334',
      paymentTermsDays: 7,
      balanceDue: 0,
      updatedAt: nowIso,
    },
  ];

  const products = buildCatalogProductsForPharmacy(pharmacyId, nowIso);
  const byKey = (k: string) => products.find((p) => p.id === `${pharmacyId}-prod-${k}`)!;

  const makeBatch = (
    key: string,
    suffix: string,
    batchNumber: string,
    daysOffset: number,
    boxesCount: number,
    extraStrips: number,
    purchasePricePerBox: number,
    netCostPerBox: number,
    salePricePerBox: number,
    supplierId = suppliers[0].id
  ): Batch => {
    const prod = byKey(key);
    const basePerBox = getBaseUnitsPerBox(prod);
    const baseUnits = boxesCount * basePerBox + extraStrips * prod.piecesPerStrip;
    return {
      id: `${pharmacyId}-batch-${key}-${suffix}`,
      pharmacyId,
      productId: prod.id,
      batchNumber,
      expiryDate: addDaysIso(referenceDate, daysOffset),
      quantityBaseUnits: baseUnits,
      purchasePricePerBox,
      netCostPerBox,
      salePricePerBox,
      supplierId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  };

  const batches: Batch[] = [
    // Panadol Extra: TWO PRICES ON SHELF ("أزمة التسعيرتين": 2 boxes @ 76 EGP old price expiring sooner + 12 boxes @ 92 EGP new price with bonus!)
    makeBatch('panadol-extra', 'old', 'PN-2409', 150, 2, 1, 60.8, 58.0, 76),
    makeBatch('panadol-extra', 'new', 'PN-2603', 480, 12, 0, 73.6, 61.33, 92),

    // Augmentin 1g: Healthy stock
    makeBatch('augmentin-1g', 'a1', 'AUG-882', 400, 8, 1, 140.8, 128.0, 176),

    // Cataflam 50mg: Supports Box, Strip, and single Tablet!
    makeBatch('cataflam-50', 'c1', 'CAT-510', 360, 9, 1, 68.8, 62.55, 86),

    // Antinal: Healthy stock
    makeBatch('antinal-caps', 'an1', 'ANT-309', 310, 10, 0, 44.8, 40.73, 56, suppliers[1].id),

    // Concor 5mg (3 strips per box! Tests exact 1/3 fractioning!)
    makeBatch('concor-5', 'cn1', 'CON-771', 520, 7, 2, 66.4, 66.4, 81, suppliers[1].id),

    // Nexium 40mg: LOW STOCK (only 1 box left, reorder level is 3!)
    makeBatch('nexium-40', 'nx1', 'NEX-114', 290, 1, 0, 229.6, 229.6, 280),

    // Cetal Syrup: LOW STOCK (only 2 bottles left, reorder level is 6!)
    makeBatch('cetal-syrup', 'ct1', 'CET-204', 240, 2, 0, 24.8, 22.55, 31),

    // Otrivin: Healthy stock
    makeBatch('otrivin-adult', 'ot1', 'OTR-901', 330, 8, 0, 30.4, 27.64, 38),

    // Brufen 600 (3 strips x 10 tablets)
    makeBatch('brufen-600', 'br1', 'BRU-445', 420, 6, 1, 62.4, 56.73, 78),

    // Amaryl 2mg (3 strips)
    makeBatch('amaryl-2', 'am1', 'AMR-612', 390, 5, 0, 71.34, 71.34, 87),

    // Congestal: Fast moving cold medicine + NEAR EXPIRY batch (48 days!)
    makeBatch('congestal-tabs', 'cg-near', 'CNG-102', 48, 4, 0, 35.2, 32.0, 44),
    makeBatch('congestal-tabs', 'cg-fresh', 'CNG-890', 410, 14, 0, 35.2, 31.29, 44),

    // Milga Advance (3 strips)
    makeBatch('milga-advance', 'ml1', 'MLG-505', 370, 7, 0, 88.8, 80.73, 111),

    // Panthenol Cream: NEAR EXPIRY ALERT (29 days remaining - ideal for OTC promo!)
    makeBatch('panthenol-cream', 'pn-near', 'PNT-019', 29, 5, 0, 31.5, 26.25, 42, suppliers[2].id),

    // Zithromax 500mg: EXPIRED BATCH (-14 days! Blocked automatically on POS!)
    makeBatch('zithromax-500', 'zt-exp', 'ZTH-004', -14, 2, 0, 108.0, 108.0, 135, suppliers[1].id),
  ];

  const samplePurchase: PurchaseInvoice = {
    id: `${pharmacyId}-pur-1001`,
    pharmacyId,
    invoiceNumber: 'INV-88412',
    supplierId: suppliers[0].id,
    supplierName: suppliers[0].name,
    status: 'RECEIVED_FULL',
    items: [
      {
        id: `${pharmacyId}-puritem-1`,
        productId: byKey('panadol-extra').id,
        productName: byKey('panadol-extra').name,
        batchId: `${pharmacyId}-batch-panadol-extra-new`,
        batchNumber: 'PN-2603',
        expiryDate: addDaysIso(referenceDate, 480),
        orderedBoxes: 10,
        receivedBoxes: 10,
        bonusBoxes: 2,
        publicPricePerBox: 92,
        pharmacistDiscountPct: 20,
        extraDiscountPct: 0,
        unitInvoiceCost: 73.6,
        netCostPerBox: 61.33,
        lineTotalCost: 736,
      },
      {
        id: `${pharmacyId}-puritem-2`,
        productId: byKey('augmentin-1g').id,
        productName: byKey('augmentin-1g').name,
        batchId: `${pharmacyId}-batch-augmentin-1g-a1`,
        batchNumber: 'AUG-882',
        expiryDate: addDaysIso(referenceDate, 400),
        orderedBoxes: 10,
        receivedBoxes: 10,
        bonusBoxes: 1,
        publicPricePerBox: 176,
        pharmacistDiscountPct: 20,
        extraDiscountPct: 0,
        unitInvoiceCost: 140.8,
        netCostPerBox: 128.0,
        lineTotalCost: 1408,
      },
    ],
    subtotalCost: 2144,
    paidAmount: 1000,
    remainingAmount: 1144,
    dueDate: addDaysIso(referenceDate, 15),
    createdByUserId: ownerUser.id,
    createdByUserName: ownerUser.name,
    createdAt: nowIso,
  };

  const fiveDaysAgoIso = new Date(referenceDate.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const samplePurchase2: PurchaseInvoice = {
    id: `${pharmacyId}-pur-1002`,
    pharmacyId,
    invoiceNumber: 'INV-77104',
    supplierId: suppliers[1].id,
    supplierName: suppliers[1].name,
    status: 'RECEIVED_FULL',
    items: [
      {
        id: `${pharmacyId}-puritem-3`,
        productId: byKey('antinal-caps').id,
        productName: byKey('antinal-caps').name,
        batchId: `${pharmacyId}-batch-antinal-caps-an1`,
        batchNumber: 'ANT-309',
        expiryDate: addDaysIso(referenceDate, 310),
        orderedBoxes: 10,
        receivedBoxes: 10,
        bonusBoxes: 1,
        publicPricePerBox: 56,
        pharmacistDiscountPct: 20,
        extraDiscountPct: 0,
        unitInvoiceCost: 44.8,
        netCostPerBox: 40.73,
        lineTotalCost: 448,
      },
      {
        id: `${pharmacyId}-puritem-4`,
        productId: byKey('concor-5').id,
        productName: byKey('concor-5').name,
        batchId: `${pharmacyId}-batch-concor-5-cn1`,
        batchNumber: 'CON-771',
        expiryDate: addDaysIso(referenceDate, 520),
        orderedBoxes: 8,
        receivedBoxes: 8,
        bonusBoxes: 0,
        publicPricePerBox: 81,
        pharmacistDiscountPct: 18,
        extraDiscountPct: 0,
        unitInvoiceCost: 66.42,
        netCostPerBox: 66.42,
        lineTotalCost: 531.36,
      },
      {
        id: `${pharmacyId}-puritem-5`,
        productId: byKey('panadol-extra').id,
        productName: byKey('panadol-extra').name,
        batchId: `${pharmacyId}-batch-panadol-extra-old`,
        batchNumber: 'PN-2409',
        expiryDate: addDaysIso(referenceDate, 150),
        orderedBoxes: 5,
        receivedBoxes: 5,
        bonusBoxes: 0,
        publicPricePerBox: 92,
        pharmacistDiscountPct: 18,
        extraDiscountPct: 0,
        unitInvoiceCost: 75.44,
        netCostPerBox: 75.44,
        lineTotalCost: 377.2,
      },
    ],
    subtotalCost: 1356.56,
    paidAmount: 0,
    remainingAmount: 1356.56,
    dueDate: addDaysIso(referenceDate, 25),
    createdByUserId: ownerUser.id,
    createdByUserName: ownerUser.name,
    createdAt: fiveDaysAgoIso,
  };

  const sampleSales: SaleInvoice[] = [
    {
      id: `${pharmacyId}-sale-101`,
      pharmacyId,
      receiptNumber: 'S-1001',
      status: 'COMPLETED',
      items: [
        {
          id: `${pharmacyId}-sitem-1`,
          productId: byKey('augmentin-1g').id,
          productName: byKey('augmentin-1g').name,
          unitType: 'BOX',
          unitQuantity: 1,
          deductedBaseUnits: 14,
          unitPrice: 176,
          unitNetCost: 128,
          discountAmount: 0,
          lineTotal: 176,
          lineProfit: 48,
          allocations: [
            {
              batchId: `${pharmacyId}-batch-augmentin-1g-a1`,
              batchNumber: 'AUG-882',
              expiryDate: addDaysIso(referenceDate, 400),
              deductedBaseUnits: 14,
              salePricePerBox: 176,
              netCostPerBox: 128,
            },
          ],
        },
        {
          id: `${pharmacyId}-sitem-2`,
          productId: byKey('concor-5').id,
          productName: byKey('concor-5').name,
          unitType: 'STRIP',
          unitQuantity: 1,
          deductedBaseUnits: 10, // 1/3 of a 30-tablet box!
          unitPrice: 27,
          unitNetCost: 22.13,
          discountAmount: 0,
          lineTotal: 27,
          lineProfit: 4.87,
          allocations: [
            {
              batchId: `${pharmacyId}-batch-concor-5-cn1`,
              batchNumber: 'CON-771',
              expiryDate: addDaysIso(referenceDate, 520),
              deductedBaseUnits: 10,
              salePricePerBox: 81,
              netCostPerBox: 66.4,
            },
          ],
        },
      ],
      subtotal: 203,
      discountTotal: 0,
      totalAmount: 203,
      totalCogs: 150.13,
      netProfit: 52.87,
      payments: [
        { method: 'CASH', amount: 103 },
        { method: 'INSTAPAY', amount: 100 },
      ],
      createdByUserId: ownerUser.id,
      createdByUserName: ownerUser.name,
      createdAt: nowIso,
    },
    {
      id: `${pharmacyId}-sale-102`,
      pharmacyId,
      receiptNumber: 'S-1002',
      status: 'COMPLETED',
      items: [
        {
          id: `${pharmacyId}-sitem-3`,
          productId: byKey('cataflam-50').id,
          productName: byKey('cataflam-50').name,
          unitType: 'STRIP',
          unitQuantity: 1,
          deductedBaseUnits: 10,
          unitPrice: 43,
          unitNetCost: 31.28,
          discountAmount: 0,
          lineTotal: 43,
          lineProfit: 11.72,
          allocations: [
            {
              batchId: `${pharmacyId}-batch-cataflam-50-c1`,
              batchNumber: 'CAT-510',
              expiryDate: addDaysIso(referenceDate, 360),
              deductedBaseUnits: 10,
              salePricePerBox: 86,
              netCostPerBox: 62.55,
            },
          ],
        },
        {
          id: `${pharmacyId}-sitem-4`,
          productId: byKey('antinal-caps').id,
          productName: byKey('antinal-caps').name,
          unitType: 'BOX',
          unitQuantity: 1,
          deductedBaseUnits: 24,
          unitPrice: 56,
          unitNetCost: 40.73,
          discountAmount: 0,
          lineTotal: 56,
          lineProfit: 15.27,
          allocations: [
            {
              batchId: `${pharmacyId}-batch-antinal-caps-an1`,
              batchNumber: 'ANT-309',
              expiryDate: addDaysIso(referenceDate, 310),
              deductedBaseUnits: 24,
              salePricePerBox: 56,
              netCostPerBox: 40.73,
            },
          ],
        },
      ],
      subtotal: 99,
      discountTotal: 0,
      totalAmount: 99,
      totalCogs: 72.01,
      netProfit: 26.99,
      payments: [{ method: 'CASH', amount: 99 }],
      createdByUserId: staffUser.id,
      createdByUserName: staffUser.name,
      createdAt: nowIso,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: `${pharmacyId}-aud-1`,
      pharmacyId,
      action: 'PURCHASE_RECEIVED',
      entityType: 'PurchaseInvoice',
      entityId: samplePurchase.id,
      summary: `استلام فاتورة مشتريات ${samplePurchase.invoiceNumber} من ${samplePurchase.supplierName} شاملة بونص مجاني`,
      userId: ownerUser.id,
      userName: ownerUser.name,
      createdAt: nowIso,
    },
    {
      id: `${pharmacyId}-aud-2`,
      pharmacyId,
      action: 'SALE_CREATED',
      entityType: 'SaleInvoice',
      entityId: sampleSales[0].id,
      summary: `بيع فاتورة ${sampleSales[0].receiptNumber} بقيمة 203 ج.م (نقدي + إنستاباي)`,
      userId: ownerUser.id,
      userName: ownerUser.name,
      createdAt: nowIso,
    },
    {
      id: `${pharmacyId}-aud-3`,
      pharmacyId,
      action: 'SALE_CREATED',
      entityType: 'SaleInvoice',
      entityId: sampleSales[1].id,
      summary: `بيع فاتورة ${sampleSales[1].receiptNumber} بقيمة 99 ج.م (شريط كتافلام + علبة أنتينال)`,
      userId: staffUser.id,
      userName: staffUser.name,
      createdAt: nowIso,
    },
  ];

  return {
    pharmacy,
    users: [ownerUser, staffUser, assistantUser],
    suppliers,
    products,
    batches,
    purchases: [samplePurchase, samplePurchase2],
    sales: sampleSales,
    auditLogs,
  };
}
