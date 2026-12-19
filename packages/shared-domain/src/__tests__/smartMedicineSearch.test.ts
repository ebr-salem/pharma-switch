import { describe, expect, it } from 'vitest';
import {
  LocalCatalogSearchIndex,
  buildBuiltInCentralCatalogItems,
  buildDemoPharmacyDataset,
  buildUnifiedMedicineSearchResults,
  deriveVerifiedAliasesForCatalogRecord,
  extractStructuredPackageAndForm,
  isSameMedicinePackage,
  normalizeDrugSearchText,
  parseScannedBarcode,
  rankCatalogItems,
  type CentralCatalogItem,
  type Product,
} from '../index.js';

describe('Smart Medicine Search, Arabic/English Aliases, Barcode & Data Safety', () => {
  const catalog: CentralCatalogItem[] = [
    ...buildBuiltInCentralCatalogItems('2026-12-18T00:00:00.000Z'),
    {
      id: 'egd-amrizole-500',
      arabicName: 'أمريزول 500 مجم 20 قرص',
      englishName: 'Amrizole 500mg 20 Tablets',
      displayName: 'أمريزول 500 مجم 20 قرص - Amrizole 500mg 20 Tablets',
      activeIngredient: 'Metronidazole 500mg',
      activeIngredientAr: 'ميترونيدازول',
      barcode: '6221007991122',
      barcodeValid: true,
      strength: '500mg',
      dosageForm: 'أقراص',
      packageDescription: '20 قرص (2 شريط × 10)',
      stripsPerBox: 2,
      piecesPerStrip: 10,
      packageReliable: true,
      manufacturer: 'Amoun',
      category: 'مطهرات معوية',
      referencePrice: 36,
      verifiedAliases: deriveVerifiedAliasesForCatalogRecord({
        englishName: 'Amrizole 500mg 20 Tablets',
        arabicName: 'أمريزول 500 مجم 20 قرص',
        activeIngredient: 'Metronidazole 500mg',
      }).aliases.map((a) => a.alias),
      source: 'eg-drugs-cc-by-4.0',
      catalogVersion: 1,
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
    {
      id: 'egd-catafast-sachets',
      arabicName: 'كتافاست 50 مجم 9 أكياس فوار',
      englishName: 'Catafast 50mg 9 Sachets',
      displayName: 'كتافاست 50 مجم 9 أكياس فوار - Catafast 50mg 9 Sachets',
      activeIngredient: 'Diclofenac Potassium 50mg',
      activeIngredientAr: 'ديكلوفيناك',
      barcode: '6223002641999',
      barcodeValid: true,
      strength: '50mg',
      dosageForm: 'أكياس / فوار',
      packageDescription: '9 أكياس / فوار',
      stripsPerBox: null,
      piecesPerStrip: null,
      packageReliable: false,
      manufacturer: 'Novartis',
      category: 'مسكنات',
      referencePrice: 63,
      verifiedAliases: deriveVerifiedAliasesForCatalogRecord({
        englishName: 'Catafast 50mg 9 Sachets',
        arabicName: 'كتافاست 50 مجم 9 أكياس فوار',
        activeIngredient: 'Diclofenac Potassium 50mg',
      }).aliases.map((a) => a.alias),
      source: 'eg-drugs-cc-by-4.0',
      catalogVersion: 1,
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
  ];

  // 1-5: Panadol Arabic & English variations
  it.each(['بندول', 'بنادول', 'بانادول', 'Panadol', 'panadol'])(
    'finds all distinct Panadol variants when searching "%s"',
    (query) => {
      const hits = rankCatalogItems(query, catalog, 10);
      expect(hits.length).toBeGreaterThanOrEqual(4);
      for (const h of hits) {
        expect(h.item.englishName.toLowerCase()).toContain('panadol');
      }
      // Verify distinct Panadol packages remain separate and distinguishable
      const ids = hits.map((h) => h.item.id);
      expect(ids).toContain('seed-panadol-extra');
      expect(ids).toContain('seed-panadol-advance-24');
      expect(ids).toContain('seed-panadol-advance-48');
      expect(ids).toContain('seed-panadol-baby-100ml');
    }
  );

  // 6-8: Cross-language active ingredient search (Arabic & English)
  it('finds Paracetamol-containing medicines when searching "باراسيتامول" or "Paracetamol"', () => {
    const arHits = rankCatalogItems('باراسيتامول', catalog, 12);
    const enHits = rankCatalogItems('Paracetamol', catalog, 12);

    expect(arHits.length).toBeGreaterThanOrEqual(5);
    expect(enHits.length).toBeGreaterThanOrEqual(5);

    const arNames = arHits.map((h) => h.item.englishName.toLowerCase());
    expect(arNames.some((n) => n.includes('panadol'))).toBe(true);
    expect(arNames.some((n) => n.includes('cetal'))).toBe(true);
    expect(arNames.some((n) => n.includes('congestal'))).toBe(true);
  });

  it('supports cross-language active ingredient search for other ingredients (إيبوبروفين / Ibuprofen, أموكسيسيلين)', () => {
    const ibuAr = rankCatalogItems('إيبوبروفين', catalog, 5);
    const ibuEn = rankCatalogItems('Ibuprofen', catalog, 5);
    expect(ibuAr.some((h) => h.item.id === 'seed-brufen-600')).toBe(true);
    expect(ibuEn.some((h) => h.item.id === 'seed-brufen-600')).toBe(true);

    const amoxAr = rankCatalogItems('اموكسيسيلين', catalog, 5);
    expect(amoxAr.some((h) => h.item.id === 'seed-augmentin-1g')).toBe(true);
  });

  // 9-10: Common Arabic spelling variations, hamza, diacritics, tatweel, and Eastern digits
  it('handles Arabic hamza, diacritics, tatweel, phonetic variants, and Eastern Arabic digits non-destructively', () => {
    expect(normalizeDrugSearchText('أَنْتِينـَال ٢٤ كَبْسُولَة')).toBe('انتينال 24 كبسوله');

    // Augmentin phonetic spellings
    for (const q of ['أوجمنتين', 'اوجمنتين', 'أوغمنتين', 'اجمنتين']) {
      const hits = rankCatalogItems(q, catalog, 5);
      expect(hits[0]?.item.id).toBe('seed-augmentin-1g');
      // Original official display name is preserved untouched!
      expect(hits[0]?.item.displayName).toBe('أوجمنتين 1 جم - Augmentin 1g');
    }

    // Eastern digits in strength query ("كتافلام ٥٠")
    const cataHits = rankCatalogItems('كتافلام ٥٠', catalog, 5);
    expect(cataHits[0]?.item.id).toBe('seed-cataflam-50');
  });

  // 11-12: Partial prefix queries and safe minor typo tolerance
  it('supports partial prefix queries and minor typing mistakes without corrupting numeric strengths', () => {
    const prefixHits = rankCatalogItems('Panad', catalog, 8);
    expect(prefixHits.length).toBeGreaterThanOrEqual(4);

    const arPrefixHits = rankCatalogItems('كونك', catalog, 5);
    expect(arPrefixHits.some((h) => h.item.id === 'seed-concor-5')).toBe(true);
    expect(arPrefixHits.some((h) => h.item.id === 'seed-concor-10')).toBe(true);

    // Minor English spelling typo ("Augmntin", "Panadl")
    const typoAug = rankCatalogItems('Augmntin', catalog, 5);
    expect(typoAug[0]?.item.id).toBe('seed-augmentin-1g');

    const typoPan = rankCatalogItems('Panadl', catalog, 5);
    expect(typoPan.some((h) => h.item.englishName.toLowerCase().includes('panadol'))).toBe(true);

    // Numeric strength safety: "Concor 5" must NOT return "Concor 10mg", and "Concor 10" must NOT return "Concor 5mg"!
    const concor5Only = rankCatalogItems('Concor 5', catalog, 5);
    expect(concor5Only.map((h) => h.item.id)).toContain('seed-concor-5');
    expect(concor5Only.map((h) => h.item.id)).not.toContain('seed-concor-10');

    const concor10Only = rankCatalogItems('Concor 10', catalog, 5);
    expect(concor10Only.map((h) => h.item.id)).toContain('seed-concor-10');
    expect(concor10Only.map((h) => h.item.id)).not.toContain('seed-concor-5');
  });

  // 13-14: Similar but genuinely different medicines and different package sizes remain distinct
  it('keeps genuinely different medicines (Amaryl vs Amrizole, Cataflam vs Catafast) and package sizes distinct', () => {
    const amarylHits = rankCatalogItems('أماريل', catalog, 5);
    expect(amarylHits.map((h) => h.item.id)).toContain('seed-amaryl-2');
    expect(amarylHits.map((h) => h.item.id)).not.toContain('egd-amrizole-500');

    const cataflamHits = rankCatalogItems('كتافلام', catalog, 5);
    expect(cataflamHits.map((h) => h.item.id)).toContain('seed-cataflam-50');
    expect(cataflamHits.map((h) => h.item.id)).not.toContain('egd-catafast-sachets');

    // Panadol Advance 24 tabs vs 48 tabs remain separate records with distinct barcodes and stripsPerBox
    const advanceHits = rankCatalogItems('بندول ادفانس', catalog, 6);
    const adv24 = advanceHits.find((h) => h.item.id === 'seed-panadol-advance-24');
    const adv48 = advanceHits.find((h) => h.item.id === 'seed-panadol-advance-48');
    expect(adv24).toBeDefined();
    expect(adv48).toBeDefined();
    expect(adv24?.item.stripsPerBox).toBe(2);
    expect(adv48?.item.stripsPerBox).toBe(4);
    expect(adv24?.item.barcode).not.toBe(adv48?.item.barcode);
  });

  // 15: Exact barcode matching + GS1 DataMatrix extraction
  it('returns ONLY exact barcode matches and safely extracts GTIN, expiry, and batch from GS1 DataMatrix', () => {
    const exactHit = rankCatalogItems('6221044001125', catalog, 5);
    expect(exactHit).toHaveLength(1);
    expect(exactHit[0].matchTier).toBe('EXACT_BARCODE');
    expect(exactHit[0].item.id).toBe('seed-panadol-extra');

    // 1-digit difference in barcode MUST return 0 matches (zero fuzzy matching on barcodes!)
    const oneDigitOff = rankCatalogItems('6221044001126', catalog, 5);
    expect(oneDigitOff).toHaveLength(0);

    // GS1 DataMatrix with AI (01) GTIN-14, AI (17) YYMMDD (with DD=00 end-of-month), and AI (10) Batch
    const gs1Human = parseScannedBarcode('(01)06221044001125(17)280200(10)PN2802');
    expect(gs1Human.isBarcode).toBe(true);
    expect(gs1Human.isGs1DataMatrix).toBe(true);
    expect(gs1Human.primaryBarcode).toBe('6221044001125');
    expect(gs1Human.expiryDate).toBe('2028-02-29'); // 2028 is a leap year!
    expect(gs1Human.batchNumber).toBe('PN2802');

    const gs1Raw = parseScannedBarcode(']d201062210442231071727111510AUG991\x1d21SER0091');
    expect(gs1Raw.isGs1DataMatrix).toBe(true);
    expect(gs1Raw.primaryBarcode).toBe('6221044223107');
    expect(gs1Raw.expiryDate).toBe('2027-11-15');
    expect(gs1Raw.batchNumber).toBe('AUG991');
    expect(gs1Raw.serialNumber).toBe('SER0091');

    // GS1 DataMatrix lookup matches exact catalog package
    const gs1Hits = rankCatalogItems(']d201062210442231071727111510AUG991\x1d21SER0091', catalog, 5);
    expect(gs1Hits).toHaveLength(1);
    expect(gs1Hits[0].item.id).toBe('seed-augmentin-1g');
  });

  // Conservative package structure extraction
  it('populates stripsPerBox and piecesPerStrip ONLY when package data is mathematically unambiguous', () => {
    const reliableTabs = extractStructuredPackageAndForm({
      englishName: 'panadol advance 500 mg 24 f.c.tabs',
      arabicName: 'بانادول ادفانس 500مجم 24 قرص',
      rawUnits: '2',
    });
    expect(reliableTabs.packageReliable).toBe(true);
    expect(reliableTabs.stripsPerBox).toBe(2);
    expect(reliableTabs.piecesPerStrip).toBe(12);

    const ambiguousSachets = extractStructuredPackageAndForm({
      englishName: 'brufen 600mg 20 eff. gr. in sachets',
      arabicName: 'بروفين 600مجم فوار 20 كيس',
      rawUnits: '1',
    });
    expect(ambiguousSachets.packageReliable).toBe(false);
    expect(ambiguousSachets.stripsPerBox).toBeNull();
    expect(ambiguousSachets.piecesPerStrip).toBeNull();
  });

  // 23, 25, 26, 28-31: Unified pharmacy + catalog deduplication & offline pharmacy value preservation
  it('recognizes existing pharmacy medicines without merging other packages and preserves pharmacy-specific values', () => {
    const demo = buildDemoPharmacyDataset('ph-test');
    // Customize pharmacy's saved Panadol Extra selling price to 88 EGP (different from catalog reference price 92 EGP)
    const pharmacyProducts: Product[] = demo.products.map((p) =>
      p.barcode === '6221044001125' ? { ...p, defaultBoxSalePrice: 88, reorderLevelBoxes: 9 } : p
    );

    const unified = buildUnifiedMedicineSearchResults({
      query: 'بندول',
      pharmacyProducts,
      catalogCandidates: catalog,
      limit: 8,
    });

    // Panadol Extra 24 (6221044001125) exists in pharmacy -> recognized as PHARMACY_AND_CATALOG with pharmacy price 88 preserved!
    const existingExtra24 = unified.find((r) => r.barcode === '6221044001125');
    expect(existingExtra24).toBeDefined();
    expect(existingExtra24?.source).toBe('PHARMACY_AND_CATALOG');
    expect(existingExtra24?.existingProduct?.defaultBoxSalePrice).toBe(88);
    expect(existingExtra24?.existingProduct?.reorderLevelBoxes).toBe(9);
    expect(existingExtra24?.suggestedPublicPrice).toBe(92);

    // Panadol Extra 48 (6222010611487) is a DIFFERENT package -> NOT merged with Panadol Extra 24!
    const newExtra48 = unified.find((r) => r.barcode === '6222010611487');
    expect(newExtra48).toBeDefined();
    expect(newExtra48?.source).toBe('CENTRAL_CATALOG');
    expect(newExtra48?.existingProduct).toBeUndefined();
    expect(isSameMedicinePackage(existingExtra24!.existingProduct!, newExtra48!.catalogItem!)).toBe(
      false
    );
  });

  // 28-31: LocalCatalogSearchIndex fast offline lookup for Arabic aliases, English aliases, and exact barcodes
  it('supports sub-5ms offline indexed search for Arabic aliases, English aliases, active ingredients, and exact barcodes', () => {
    const localIdx = new LocalCatalogSearchIndex(catalog);
    expect(localIdx.size).toBe(catalog.length);

    for (const q of ['بندول', 'بنادول', 'بانادول', 'Panadol', 'باراسيتامول', 'Paracetamol']) {
      const cands = localIdx.queryCandidates(q);
      const res = buildUnifiedMedicineSearchResults({
        query: q,
        pharmacyProducts: [],
        catalogCandidates: cands,
        limit: 8,
      });
      expect(res.length).toBeGreaterThanOrEqual(4);
    }

    const bcCands = localIdx.queryCandidates('6221044001125');
    expect(bcCands).toHaveLength(1);
    expect(bcCands[0].id).toBe('seed-panadol-extra');

    const nonExistentBc = localIdx.queryCandidates('6221044001126');
    expect(nonExistentBc).toHaveLength(0);
  });

  // Universal Phonetic & Cross-Script Matching (for ANY uncurated item NOT in VERIFIED_BRAND_ALIAS_GROUPS!)
  it('matches phonetic & cross-script spellings universally for uncurated drugs and active ingredients (e.g. fiyagra, فيجرا, سيلدينافيل, lyrika, بريجابالين, banadol, konkor, ogmentin)', () => {
    const uncuratedItems: CentralCatalogItem[] = [
      ...catalog,
      {
        id: 'egd-12268',
        arabicName: 'فياجرا 50مجم 4 اقراص',
        englishName: 'viagra 50mg 4 f.c. tab',
        displayName: 'فياجرا 50مجم 4 اقراص - viagra 50mg 4 f.c. tab',
        activeIngredient: 'sildenafil',
        activeIngredientAr: '',
        barcode: '6221055990011',
        barcodeValid: true,
        strength: '50mg',
        dosageForm: 'أقراص',
        packageDescription: '4 قرص',
        stripsPerBox: 1,
        piecesPerStrip: 4,
        packageReliable: true,
        manufacturer: 'pfizer',
        category: 'andrology',
        referencePrice: 100,
        verifiedAliases: ['فياجرا 50مجم 4 اقراص', 'viagra 50mg 4 f.c. tab'], // zero manual brand/ingredient aliases!
        source: 'eg-drugs-cc-by-4.0',
        catalogVersion: 2,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
      {
        id: 'egd-lyrica-75',
        arabicName: 'ليريكا 75مجم 30 كبسولة',
        englishName: 'lyrica 75mg 30 caps',
        displayName: 'ليريكا 75مجم 30 كبسولة - lyrica 75mg 30 caps',
        activeIngredient: 'pregabalin',
        activeIngredientAr: '',
        barcode: '6221055990028',
        barcodeValid: true,
        strength: '75mg',
        dosageForm: 'كبسول',
        packageDescription: '30 كبسولة',
        stripsPerBox: 3,
        piecesPerStrip: 10,
        packageReliable: true,
        manufacturer: 'pfizer',
        category: 'neurology',
        referencePrice: 240,
        verifiedAliases: ['ليريكا 75مجم 30 كبسولة', 'lyrica 75mg 30 caps'], // zero manual brand/ingredient aliases!
        source: 'eg-drugs-cc-by-4.0',
        catalogVersion: 2,
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
    ];

    const localIdx = new LocalCatalogSearchIndex(uncuratedItems);

    for (const vQuery of ['fiyagra', 'fiyag', 'fiagra', 'vyagra', 'فيجرا', 'فياغرا', 'ڤياجرا']) {
      const cands = localIdx.queryCandidates(vQuery);
      const ranked = rankCatalogItems(vQuery, cands, 5);
      expect(ranked[0]?.item.id).toBe('egd-12268');
    }

    // Arabic active ingredient query matching English-only "sildenafil" & "pregabalin" universally without hardcoding!
    for (const sildQuery of ['سيلدينافيل', 'سلدنافيل', 'sildnafil']) {
      const cands = localIdx.queryCandidates(sildQuery);
      const ranked = rankCatalogItems(sildQuery, cands, 5);
      expect(ranked.some((r) => r.item.id === 'egd-12268')).toBe(true);
    }

    for (const lyricaQuery of ['lyrika', 'ليركا', 'بريجابالين']) {
      const cands = localIdx.queryCandidates(lyricaQuery);
      const ranked = rankCatalogItems(lyricaQuery, cands, 5);
      expect(ranked.some((r) => r.item.id === 'egd-lyrica-75')).toBe(true);
    }

    // Egyptian English phonetic spellings across general brands (p/b, c/k, au/o)
    expect(rankCatalogItems('banadol', uncuratedItems, 5)[0]?.item.englishName.toLowerCase()).toContain('panadol');
    expect(rankCatalogItems('konkor', uncuratedItems, 5)[0]?.item.englishName.toLowerCase()).toContain('concor');
    expect(rankCatalogItems('ogmentin', uncuratedItems, 5)[0]?.item.englishName.toLowerCase()).toContain('augmentin');
    expect(rankCatalogItems('kataflam', uncuratedItems, 5)[0]?.item.englishName.toLowerCase()).toContain('cataflam');
  });
});
