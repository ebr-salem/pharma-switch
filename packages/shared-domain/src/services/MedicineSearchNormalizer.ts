export interface ParsedBarcodeResult {
  raw: string;
  isBarcode: boolean;
  isGs1DataMatrix: boolean;
  primaryBarcode: string;
  candidateBarcodes: string[];
  expiryDate?: string;   // YYYY-MM-DD when safely extracted from GS1 AI (17)
  batchNumber?: string;  // Lot/Batch number when safely extracted from GS1 AI (10)
  serialNumber?: string; // Serial number when present in GS1 AI (21)
}

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_RE = /\u0640/g;

const ARABIC_CHAR_MAP: Record<string, string> = {
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
  'ٱ': 'ا',
  'ؤ': 'و',
  'ئ': 'ي',
  'ى': 'ي',
  'ة': 'ه',
  // Common mobile keyboard variants (Persian/Urdu/Arabic extended)
  'ک': 'ك',
  'ی': 'ي',
  'ے': 'ي',
  'ڤ': 'ف',
  'پ': 'ب',
  'چ': 'ش',
  'گ': 'ج',
  'ژ': 'ج',
};

const EASTERN_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

/**
 * Converts Eastern Arabic / Persian numerals to standard ASCII digits without altering other characters.
 */
export function normalizeDigits(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    out += EASTERN_DIGIT_MAP[ch] ?? ch;
  }
  return out;
}

/**
 * Non-destructive search normalizer for Egyptian Arabic and English medicine queries and index fields.
 *
 * Rules:
 * - Preserves original display names (this function returns a searchable representation only).
 * - Normalizes Arabic hamza/alef variants (أ/إ/آ/ٱ -> ا), alef maqsura (ى -> ي), teh marbuta (ة -> ه),
 *   diacritics (tashkeel), tatweel, and common phone keyboard letter variants (ڤ -> ف, ک -> ك, ی -> ي).
 * - Normalizes Arabic-Indic digits (٥٠٠ -> 500), English casing, extra whitespace, and punctuation.
 * - Separates glued number-unit boundaries (e.g. "500mg" -> "500 mg", "500مجم" -> "500 مجم") while
 *   keeping decimal numbers ("0.1", "62.5") intact so genuinely different strengths remain distinct.
 */
export function normalizeDrugSearchText(input: string): string {
  if (!input) return '';

  let s = normalizeDigits(input)
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(TATWEEL_RE, '')
    .toLowerCase();

  let mapped = '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    mapped += ARABIC_CHAR_MAP[ch] ?? ch;
  }
  s = mapped;

  // Protect decimal points between digits (e.g. 0.1, 62.5), replace other punctuation with spaces
  s = s.replace(/(\d)\.(\d)/g, '$1__DEC__$2');
  s = s.replace(/[^\p{L}\p{N}_]+/gu, ' ');
  s = s.replace(/__DEC__/g, '.');
  s = s.replace(/_/g, ' ');

  // Separate glued digits and letters ("500mg" -> "500 mg", "500مجم" -> "500 مجم")
  s = s.replace(/(\d(?:\.\d+)?)([\p{L}])/gu, '$1 $2');
  s = s.replace(/([\p{L}])(\d)/gu, '$1 $2');

  // Canonicalize common unit abbreviations so "1gm", "1 gm", "1g" or "500مجم", "500ملجم" align cleanly
  s = s
    .replace(/\bgm\b/g, 'g')
    .replace(/\bملجم\b/g, 'مجم')
    .replace(/\bملل\b/g, 'مل')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/**
 * Tokenizes a normalized search string into non-empty tokens.
 */
export function tokenizeSearchText(input: string): string[] {
  const norm = normalizeDrugSearchText(input);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

/**
 * Extracts numeric tokens (strengths, concentrations, counts) from text so search ranking
 * never conflates different strengths or package counts via typo tolerance.
 */
export function extractNumericTokens(input: string): string[] {
  const norm = normalizeDrugSearchText(input);
  if (!norm) return [];
  const matches = norm.match(/\b\d+(?:\.\d+)?\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

const ARABIC_TO_PHONETIC_LATIN: Record<string, string> = {
  'ا': 'a',
  'أ': 'a',
  'إ': 'a',
  'آ': 'a',
  'ٱ': 'a',
  'ع': 'a',
  'ب': 'b',
  'پ': 'b',
  'ت': 't',
  'ط': 't',
  'ة': 'a',
  'ث': 's',
  'س': 's',
  'ص': 's',
  'ج': 'g',
  'غ': 'g',
  'گ': 'g',
  'ح': 'h',
  'ه': 'h',
  'خ': 'k',
  'ق': 'k',
  'ك': 'k',
  'ک': 'k',
  'د': 'd',
  'ض': 'd',
  'ذ': 'z',
  'ز': 'z',
  'ظ': 'z',
  'ر': 'r',
  'ش': 'sh',
  'چ': 'sh',
  'ف': 'f',
  'ڤ': 'f',
  'ل': 'l',
  'م': 'm',
  'ن': 'n',
  'و': 'o',
  'ؤ': 'o',
  'ي': 'i',
  'ى': 'a',
  'ئ': 'i',
  'ی': 'i',
  'ے': 'i',
};

const DOSAGE_STOP_WORDS = new Set([
  'tab',
  'tabs',
  'tablet',
  'tablets',
  'cap',
  'caps',
  'capsule',
  'capsules',
  'caplet',
  'caplets',
  'syr',
  'syrup',
  'susp',
  'suspension',
  'amp',
  'ampoule',
  'ampoules',
  'vial',
  'vials',
  'cream',
  'oint',
  'ointment',
  'gel',
  'drops',
  'oral',
  'spray',
  'inhaler',
  'sachet',
  'sachets',
  'supp',
  'suppository',
  'lotion',
  'shampoo',
  'wash',
  'sugar',
  'coated',
  'film',
  'soft',
  'gelatin',
  'قرص',
  'اقراص',
  'كبسول',
  'كبسوله',
  'كبسولات',
  'شراب',
  'معلق',
  'امبول',
  'امبولات',
  'فيال',
  'كريم',
  'مرهم',
  'جل',
  'نقط',
  'قطره',
  'بخاخ',
  'فوار',
  'كيس',
  'اكياس',
  'لبوس',
  'اقماع',
  'زجاجه',
  'عبوه',
  'مجم',
  'ملجم',
  'جم',
  'مل',
]);

/**
 * Converts ANY single English OR Arabic word (>= 3 letters) into a shared canonical
 * Egyptian vowel-aware phonetic token so cross-script & phonetic spellings align universally across all 27K+ items:
 * - "fiyagra", "fiagra", "vyagra", "viagra", "فياجرا", "فياغرا", "ڤياجرا" -> "fiagra"
 * - "foltaren", "voltaren", "فولتارين" -> "foltaren" / "foltarin"
 * - "banadol", "panadol", "بانادول" -> "banadol"
 * - "konkor", "concor", "كونكور" -> "konkor"
 * - "ogmentin", "augmentin" -> "ogmentin"
 * - "kataflam", "cataflam" -> "kataflam"
 */
export function toEgyptianPhoneticToken(rawWord: string): string {
  const norm = normalizeDrugSearchText(rawWord);
  if (!norm || /\d/.test(norm)) return '';

  // Arabic script token -> map to shared Egyptian Latin phonetic alphabet
  if (/[\u0600-\u06FF]/.test(norm)) {
    let out = '';
    for (let i = 0; i < norm.length; i += 1) {
      out += ARABIC_TO_PHONETIC_LATIN[norm[i]] ?? '';
    }
    if (out.length < 3) return '';
    out = out
      .replace(/(?:iya|eya|aya|ia)/g, 'ia')
      .replace(/([a-z])\1+/g, '$1');
    return out.length >= 3 ? out : '';
  }

  // Latin script token -> map English pharmaceutical orthography to shared Egyptian phonetic form
  if (!/^[a-z]{3,}$/.test(norm)) return '';
  let w = norm
    .replace(/ph/g, 'f')
    .replace(/ch(?=[lry])/g, 'k')
    .replace(/ch/g, 'sh')
    .replace(/th/g, 's')
    .replace(/qu/g, 'kw')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/v/g, 'f')
    .replace(/p/g, 'b')
    .replace(/j/g, 'g')
    .replace(/(?:iya|eya|aya|ia|ya|ea)/g, 'ia')
    .replace(/(?:au|ou|ow|oo)/g, 'o')
    .replace(/(?:ee|ie|ei|y)/g, 'i')
    .replace(/([a-z])\1+/g, '$1');

  return w.length >= 3 ? w : '';
}

/**
 * Converts ANY English OR Arabic word into a consonant skeleton (preserving initial vowel presence as 'a'
 * and stripping medial/final short/long vowels) so vowel-dropped spellings match universally across all 27K+ items:
 * - "viagra", "fiyagra", "فياجرا", "فيجرا" -> "fgr"
 * - "sildenafil", "سيلدينافيل", "سلدنافيل" -> "sldnfl"
 * - "pregabalin", "بريجابالين" -> "brgbln"
 * - "panadol", "banadol", "بندول", "بنادول", "بانادول" -> "bndl"
 * - "augmentin", "ogmentin", "أوجمنتين", "اجمنتين" -> "agmntn"
 */
export function toPhoneticSkeleton(rawWord: string): string {
  const phon = toEgyptianPhoneticToken(rawWord);
  if (!phon) return '';
  const first = 'aeiou'.includes(phon[0]) ? 'a' : phon[0];
  const rest = phon.slice(1).replace(/[aeiouw]/g, '');
  const skel = (first + rest).replace(/([a-z])\1+/g, '$1');
  return skel.length >= 3 ? skel : '';
}

/**
 * Extracts universal phonetic and consonant-skeleton tokens for a text phrase,
 * skipping generic dosage/unit stop-words so phonetic matching focuses purely on drug/ingredient identity.
 */
export function extractPhoneticSignature(
  text: string,
  options?: { maxWords?: number; minSkeletonLen?: number }
): { phoneticTokens: string[]; skeletonTokens: string[] } {
  const tokens = tokenizeSearchText(text).filter(
    (t) => t.length >= 3 && !/^\d/.test(t) && !DOSAGE_STOP_WORDS.has(t)
  );
  const sliced = options?.maxWords ? tokens.slice(0, options.maxWords) : tokens;
  const minSkel = options?.minSkeletonLen ?? 3;

  const phonSet = new Set<string>();
  const skelSet = new Set<string>();

  for (const tok of sliced) {
    const p = toEgyptianPhoneticToken(tok);
    if (p) phonSet.add(p);
    const s = toPhoneticSkeleton(tok);
    if (s && s.length >= minSkel) skelSet.add(s);
  }

  return {
    phoneticTokens: Array.from(phonSet),
    skeletonTokens: Array.from(skelSet),
  };
}

/**
 * Converts GS1 YYMMDD date string into ISO YYYY-MM-DD safely.
 * Per GS1 General Specifications, DD = "00" denotes the last day of that month.
 */
function parseGs1ExpiryDate(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  const dd = Number(yymmdd.slice(4, 6));

  if (mm < 1 || mm > 12 || dd > 31) return undefined;

  const fullYear = yy >= 70 ? 1900 + yy : 2000 + yy;
  if (dd === 0) {
    // Last day of month mm
    const lastDay = new Date(Date.UTC(fullYear, mm, 0)).getUTCDate();
    return `${fullYear}-${String(mm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }

  const candidate = new Date(Date.UTC(fullYear, mm - 1, dd));
  if (
    candidate.getUTCFullYear() !== fullYear ||
    candidate.getUTCMonth() !== mm - 1 ||
    candidate.getUTCDate() !== dd
  ) {
    return undefined;
  }

  return `${fullYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function buildGtinCandidates(gtinOrEan: string): { primary: string; candidates: string[] } {
  const clean = gtinOrEan.trim();
  const set = new Set<string>();
  if (clean.length === 14 && clean.startsWith('0')) {
    const ean13 = clean.slice(1);
    set.add(ean13);
    set.add(clean);
    return { primary: ean13, candidates: Array.from(set) };
  }
  set.add(clean);
  if (clean.length === 13) {
    set.add(`0${clean}`);
  }
  return { primary: clean, candidates: Array.from(set) };
}

/**
 * Parses standard 1D barcodes (EAN-8, UPC-A, EAN-13, GTIN-14) as well as
 * 2D GS1 DataMatrix strings (both human-readable "(01)...(17)...(10)..." and raw FNC1/\x1D streams).
 * Never assumes every DataMatrix has the same AIs; extracts expiry and batch only when valid.
 */
export function parseScannedBarcode(rawInput: string): ParsedBarcodeResult {
  const trimmed = normalizeDigits((rawInput ?? '').trim());
  if (!trimmed) {
    return {
      raw: '',
      isBarcode: false,
      isGs1DataMatrix: false,
      primaryBarcode: '',
      candidateBarcodes: [],
    };
  }

  // Strip optional GS1 symbology identifier prefixes like ]d2, ]C1, ]Q3
  let stream = trimmed.replace(/^\][A-Za-z][0-9]/, '');

  // Case 1: Human-readable parenthesized GS1 string e.g. (01)06221044001125(17)280630(10)PN2603(21)SER123
  if (/^\(01\)\d{14}/.test(stream)) {
    const gtinMatch = stream.match(/\(01\)(\d{14})/);
    if (gtinMatch) {
      const { primary, candidates } = buildGtinCandidates(gtinMatch[1]);
      const expMatch = stream.match(/\(17\)(\d{6})/);
      const batchMatch = stream.match(/\(10\)([^\(\x1d]{1,20})/);
      const serialMatch = stream.match(/\(21\)([^\(\x1d]{1,20})/);

      return {
        raw: trimmed,
        isBarcode: true,
        isGs1DataMatrix: true,
        primaryBarcode: primary,
        candidateBarcodes: candidates,
        expiryDate: expMatch ? parseGs1ExpiryDate(expMatch[1]) : undefined,
        batchNumber: batchMatch ? batchMatch[1].trim() || undefined : undefined,
        serialNumber: serialMatch ? serialMatch[1].trim() || undefined : undefined,
      };
    }
  }

  // Case 2: Raw GS1 DataMatrix element string starting with AI 01 + 14-digit GTIN and extra AIs
  const hasGsSeparator = stream.includes('\x1d');
  if ((hasGsSeparator || stream.length >= 22) && /^01\d{14}/.test(stream)) {
    const gtin = stream.slice(2, 16);
    let cursor = 16;
    let expiryDate: string | undefined;
    let batchNumber: string | undefined;
    let serialNumber: string | undefined;

    while (cursor < stream.length) {
      if (stream[cursor] === '\x1d') {
        cursor += 1;
        continue;
      }
      const ai2 = stream.slice(cursor, cursor + 2);
      if (ai2 === '17' && cursor + 8 <= stream.length) {
        const rawExp = stream.slice(cursor + 2, cursor + 8);
        const parsed = parseGs1ExpiryDate(rawExp);
        if (parsed) {
          expiryDate = parsed;
          cursor += 8;
          continue;
        }
      }
      if (ai2 === '11' || ai2 === '13' || ai2 === '15') {
        // Fixed-length 6-digit date AIs (production, packaging, best-before)
        if (cursor + 8 <= stream.length && /^\d{6}$/.test(stream.slice(cursor + 2, cursor + 8))) {
          cursor += 8;
          continue;
        }
      }
      if (ai2 === '10') {
        const rest = stream.slice(cursor + 2);
        const gsIdx = rest.indexOf('\x1d');
        const val = (gsIdx >= 0 ? rest.slice(0, gsIdx) : rest.slice(0, 20)).trim();
        if (val) batchNumber = val;
        cursor += 2 + (gsIdx >= 0 ? gsIdx + 1 : rest.length);
        continue;
      }
      if (ai2 === '21') {
        const rest = stream.slice(cursor + 2);
        const gsIdx = rest.indexOf('\x1d');
        const val = (gsIdx >= 0 ? rest.slice(0, gsIdx) : rest.slice(0, 20)).trim();
        if (val) serialNumber = val;
        cursor += 2 + (gsIdx >= 0 ? gsIdx + 1 : rest.length);
        continue;
      }
      // Stop safely on unrecognized variable AI without guessing
      break;
    }

    const { primary, candidates } = buildGtinCandidates(gtin);
    return {
      raw: trimmed,
      isBarcode: true,
      isGs1DataMatrix: true,
      primaryBarcode: primary,
      candidateBarcodes: candidates,
      expiryDate,
      batchNumber,
      serialNumber,
    };
  }

  // Case 3: Standard numeric 1D barcode (EAN-8, UPC-A, EAN-13, GTIN-14, or local numeric code >= 6 digits)
  if (/^\d{6,18}$/.test(stream)) {
    const { primary, candidates } = buildGtinCandidates(stream);
    return {
      raw: trimmed,
      isBarcode: true,
      isGs1DataMatrix: false,
      primaryBarcode: primary,
      candidateBarcodes: candidates,
    };
  }

  return {
    raw: trimmed,
    isBarcode: false,
    isGs1DataMatrix: false,
    primaryBarcode: '',
    candidateBarcodes: [],
  };
}

/**
 * Determines whether a search input should be treated as a strict barcode lookup (exact match only).
 */
export function isLikelyBarcodeQuery(query: string): boolean {
  return parseScannedBarcode(query).isBarcode;
}
