import type {
  CatalogVerifiedAlias,
  CentralCatalogItem,
  Product,
} from '../entities/types.js';
import { EGYPTIAN_DRUG_TEMPLATES } from './EgyptianDrugSeed.js';
import {
  extractPhoneticSignature,
  normalizeDigits,
  normalizeDrugSearchText,
} from '../services/MedicineSearchNormalizer.js';

export interface VerifiedBrandAliasGroup {
  canonicalEn: string;
  englishVariants: string[];
  arabicVariants: string[];
}

export interface VerifiedIngredientAliasGroup {
  canonicalEn: string;
  canonicalAr: string;
  englishVariants: string[];
  arabicVariants: string[];
}

/**
 * Carefully reviewed, brand-preserving alias mappings for Egyptian pharmaceutical brands.
 * Never merges distinct brands; maps only verified phonetic/transliteration spellings of the SAME brand.
 */
export const VERIFIED_BRAND_ALIAS_GROUPS: VerifiedBrandAliasGroup[] = [
  {
    canonicalEn: 'panadol',
    englishVariants: ['Panadol'],
    arabicVariants: ['بانادول', 'بنادول', 'بندول'],
  },
  {
    canonicalEn: 'augmentin',
    englishVariants: ['Augmentin'],
    arabicVariants: ['أوجمنتين', 'اوجمنتين', 'أوغمنتين', 'اوغمنتين', 'اجمنتين'],
  },
  {
    canonicalEn: 'cataflam',
    englishVariants: ['Cataflam'],
    arabicVariants: ['كتافلام', 'كاتافلام'],
  },
  {
    canonicalEn: 'catafast',
    englishVariants: ['Catafast'],
    arabicVariants: ['كتافاست', 'كاتافاست'],
  },
  {
    canonicalEn: 'antinal',
    englishVariants: ['Antinal'],
    arabicVariants: ['أنتينال', 'انتينال'],
  },
  {
    canonicalEn: 'concor',
    englishVariants: ['Concor'],
    arabicVariants: ['كونكور', 'كنكور'],
  },
  {
    canonicalEn: 'nexium',
    englishVariants: ['Nexium'],
    arabicVariants: ['نيكسيوم', 'نكسيوم', 'نيكسيم'],
  },
  {
    canonicalEn: 'controloc',
    englishVariants: ['Controloc'],
    arabicVariants: ['كونترولوك', 'كنترولوك'],
  },
  {
    canonicalEn: 'cetal',
    englishVariants: ['Cetal'],
    arabicVariants: ['سيتال', 'ستال'],
  },
  {
    canonicalEn: 'otrivin',
    englishVariants: ['Otrivin'],
    arabicVariants: ['أوتريفين', 'اوتريفين', 'أوتريڤين', 'اوترفين'],
  },
  {
    canonicalEn: 'brufen',
    englishVariants: ['Brufen'],
    arabicVariants: ['بروفين', 'بروڤين', 'بروفن'],
  },
  {
    canonicalEn: 'amaryl',
    englishVariants: ['Amaryl'],
    arabicVariants: ['أماريل', 'اماريل'],
  },
  {
    canonicalEn: 'glucophage',
    englishVariants: ['Glucophage'],
    arabicVariants: ['جلوكوفاج', 'غلوكوفاج'],
  },
  {
    canonicalEn: 'cidophage',
    englishVariants: ['Cidophage'],
    arabicVariants: ['سيدوفاج'],
  },
  {
    canonicalEn: 'congestal',
    englishVariants: ['Congestal'],
    arabicVariants: ['كونجستال', 'كنجستال', 'كونجيستال'],
  },
  {
    canonicalEn: 'milga',
    englishVariants: ['Milga'],
    arabicVariants: ['ميلجا', 'ملجا', 'ميلغا'],
  },
  {
    canonicalEn: 'panthenol',
    englishVariants: ['Panthenol'],
    arabicVariants: ['بانثينول', 'بنتينول', 'بانثنول'],
  },
  {
    canonicalEn: 'zithromax',
    englishVariants: ['Zithromax'],
    arabicVariants: ['زيثروماكس', 'زيسروماكس'],
  },
  {
    canonicalEn: 'voltaren',
    englishVariants: ['Voltaren'],
    arabicVariants: ['فولتارين', 'ڤولتارين', 'فولترين'],
  },
  {
    canonicalEn: 'hibiotic',
    englishVariants: ['Hibiotic'],
    arabicVariants: ['هايبيوتك', 'هاي بيوتك', 'هايبوتك'],
  },
  {
    canonicalEn: 'megamox',
    englishVariants: ['Megamox'],
    arabicVariants: ['ميجاموكس', 'ميغاموكس'],
  },
  {
    canonicalEn: 'flumox',
    englishVariants: ['Flumox'],
    arabicVariants: ['فلوموكس', 'فلموكس'],
  },
  {
    canonicalEn: 'flagyl',
    englishVariants: ['Flagyl'],
    arabicVariants: ['فلاجيل', 'فلجيل'],
  },
  {
    canonicalEn: 'amrizole',
    englishVariants: ['Amrizole'],
    arabicVariants: ['أمريزول', 'امريزول'],
  },
  {
    canonicalEn: 'streptoquin',
    englishVariants: ['Streptoquin'],
    arabicVariants: ['ستربتوكين', 'استربتوكين'],
  },
  {
    canonicalEn: 'antodine',
    englishVariants: ['Antodine'],
    arabicVariants: ['أنتودين', 'انتودين'],
  },
  {
    canonicalEn: 'gast reg',
    englishVariants: ['Gast-Reg', 'Gast Reg'],
    arabicVariants: ['جاست ريج', 'جاستريج'],
  },
  {
    canonicalEn: 'motilium',
    englishVariants: ['Motilium'],
    arabicVariants: ['موتيليوم', 'موتليم'],
  },
  {
    canonicalEn: 'plavix',
    englishVariants: ['Plavix'],
    arabicVariants: ['بلافيكس', 'بلافكس'],
  },
  {
    canonicalEn: 'lipitor',
    englishVariants: ['Lipitor'],
    arabicVariants: ['ليبيتور', 'لبتور'],
  },
  {
    canonicalEn: 'crestor',
    englishVariants: ['Crestor'],
    arabicVariants: ['كريستور', 'كرستور'],
  },
  {
    canonicalEn: 'zyrtec',
    englishVariants: ['Zyrtec'],
    arabicVariants: ['زيرتك', 'زيرتيك'],
  },
  {
    canonicalEn: 'telfast',
    englishVariants: ['Telfast'],
    arabicVariants: ['تلفاست', 'تيليفاست'],
  },
  {
    canonicalEn: 'claritine',
    englishVariants: ['Claritine'],
    arabicVariants: ['كلاريتين', 'كلارتين'],
  },
  {
    canonicalEn: 'ventolin',
    englishVariants: ['Ventolin'],
    arabicVariants: ['فنتولين', 'ڤنتولين'],
  },
  {
    canonicalEn: 'alphintern',
    englishVariants: ['Alphintern'],
    arabicVariants: ['ألفينترن', 'الفينترن', 'الفنترن'],
  },
  {
    canonicalEn: 'ambezim',
    englishVariants: ['Ambezim'],
    arabicVariants: ['أمبيزيم', 'امبيزيم'],
  },
  {
    canonicalEn: 'ketofan',
    englishVariants: ['Ketofan'],
    arabicVariants: ['كيتوفان', 'كتوفان'],
  },
  {
    canonicalEn: 'ketolac',
    englishVariants: ['Ketolac'],
    arabicVariants: ['كيتولاك', 'كتولاك'],
  },
  {
    canonicalEn: 'abimol',
    englishVariants: ['Abimol'],
    arabicVariants: ['أبيمول', 'ابيمول'],
  },
  {
    canonicalEn: 'adol',
    englishVariants: ['Adol'],
    arabicVariants: ['أدول', 'ادول'],
  },
  {
    canonicalEn: 'paramol',
    englishVariants: ['Paramol'],
    arabicVariants: ['بارامول', 'برامول'],
  },
  {
    canonicalEn: 'comtrex',
    englishVariants: ['Comtrex'],
    arabicVariants: ['كومتركس', 'كومتريكس'],
  },
  {
    canonicalEn: 'powercaps',
    englishVariants: ['Powercaps'],
    arabicVariants: ['باور كابس', 'باوركابس'],
  },
  {
    canonicalEn: 'neuroton',
    englishVariants: ['Neuroton'],
    arabicVariants: ['نيوروتون', 'نيروتون'],
  },
  {
    canonicalEn: 'neurobion',
    englishVariants: ['Neurobion'],
    arabicVariants: ['نيوروبيون', 'نيروبيون'],
  },
  {
    canonicalEn: 'jusprin',
    englishVariants: ['Jusprin'],
    arabicVariants: ['جوسبرين', 'جاسبرين'],
  },
  {
    canonicalEn: 'aspirin',
    englishVariants: ['Aspirin'],
    arabicVariants: ['أسبرين', 'اسبرين'],
  },
  {
    canonicalEn: 'janumet',
    englishVariants: ['Janumet'],
    arabicVariants: ['جانوميت', 'جانومت'],
  },
  {
    canonicalEn: 'galvus',
    englishVariants: ['Galvus'],
    arabicVariants: ['جالفوس', 'جالڤوس'],
  },
  {
    canonicalEn: 'diamicron',
    englishVariants: ['Diamicron'],
    arabicVariants: ['دياميكرون', 'ديميكرون'],
  },
  {
    canonicalEn: 'euthyrox',
    englishVariants: ['Euthyrox'],
    arabicVariants: ['يوثيروكس'],
  },
  {
    canonicalEn: 'eltroxin',
    englishVariants: ['Eltroxin'],
    arabicVariants: ['إلتروكسين', 'التروكسين'],
  },
  {
    canonicalEn: 'tavanic',
    englishVariants: ['Tavanic'],
    arabicVariants: ['تافانيك', 'تاڤانيك'],
  },
  {
    canonicalEn: 'ciprobay',
    englishVariants: ['Ciprobay'],
    arabicVariants: ['سيبروباي'],
  },
  {
    canonicalEn: 'suprax',
    englishVariants: ['Suprax'],
    arabicVariants: ['سوبراكس'],
  },
  {
    canonicalEn: 'cefotax',
    englishVariants: ['Cefotax'],
    arabicVariants: ['سيفوتاكس'],
  },
  {
    canonicalEn: 'unictam',
    englishVariants: ['Unictam'],
    arabicVariants: ['يونيكتام', 'يونكتام'],
  },
  {
    canonicalEn: 'curam',
    englishVariants: ['Curam'],
    arabicVariants: ['كيورام'],
  },
  {
    canonicalEn: 'klavox',
    englishVariants: ['Klavox'],
    arabicVariants: ['كلافوكس'],
  },
  {
    canonicalEn: 'fucidin',
    englishVariants: ['Fucidin'],
    arabicVariants: ['فيوسيدين', 'فيوسدين'],
  },
  {
    canonicalEn: 'fucicort',
    englishVariants: ['Fucicort'],
    arabicVariants: ['فيوسيكورت'],
  },
  {
    canonicalEn: 'kenacomb',
    englishVariants: ['Kenacomb'],
    arabicVariants: ['كيناكومب'],
  },
  {
    canonicalEn: 'mebo',
    englishVariants: ['Mebo'],
    arabicVariants: ['ميبو'],
  },
  {
    canonicalEn: 'betadine',
    englishVariants: ['Betadine'],
    arabicVariants: ['بيتادين'],
  },
];

const SUBVARIANT_QUALIFIERS: { en: string; ar: string[] }[] = [
  { en: 'extra', ar: ['إكسترا', 'اكسترا'] },
  { en: 'advance', ar: ['أدفانس', 'ادفانس'] },
  { en: 'optizorb', ar: ['أوبتيزورب', 'اوبتيزورب'] },
  { en: 'joint', ar: ['جوينت'] },
  { en: 'baby', ar: ['بيبي'] },
  { en: 'night', ar: ['نايت'] },
  { en: 'migraine', ar: ['ميجرين'] },
  { en: 'cold', ar: ['كولد'] },
  { en: 'sinus', ar: ['سينس', 'ساينس'] },
  { en: 'plus', ar: ['بلس'] },
  { en: 'forte', ar: ['فورت'] },
];

/**
 * Bilingual Verified Active Pharmaceutical Ingredient dictionary.
 * Enables cross-language active ingredient lookup (e.g. "باراسيتامول" <-> "Paracetamol").
 */
export const VERIFIED_INGREDIENT_ALIAS_GROUPS: VerifiedIngredientAliasGroup[] = [
  {
    canonicalEn: 'paracetamol',
    canonicalAr: 'باراسيتامول',
    englishVariants: ['Paracetamol', 'Acetaminophen'],
    arabicVariants: ['باراسيتامول', 'براسيتامول', 'باراستامول', 'أسيتامينوفين', 'اسيتامينوفين'],
  },
  {
    canonicalEn: 'caffeine',
    canonicalAr: 'كافيين',
    englishVariants: ['Caffeine'],
    arabicVariants: ['كافيين'],
  },
  {
    canonicalEn: 'ibuprofen',
    canonicalAr: 'إيبوبروفين',
    englishVariants: ['Ibuprofen'],
    arabicVariants: ['إيبوبروفين', 'ايبوبروفين', 'أيبوبروفين'],
  },
  {
    canonicalEn: 'diclofenac',
    canonicalAr: 'ديكلوفيناك',
    englishVariants: ['Diclofenac', 'Diclofenac Potassium', 'Diclofenac Sodium'],
    arabicVariants: ['ديكلوفيناك', 'دكلوفيناك', 'ديكلوفيناك بوتاسيوم', 'ديكلوفيناك صوديوم'],
  },
  {
    canonicalEn: 'ketoprofen',
    canonicalAr: 'كيتوبروفين',
    englishVariants: ['Ketoprofen'],
    arabicVariants: ['كيتوبروفين'],
  },
  {
    canonicalEn: 'ketorolac',
    canonicalAr: 'كيتورولاك',
    englishVariants: ['Ketorolac'],
    arabicVariants: ['كيتورولاك'],
  },
  {
    canonicalEn: 'meloxicam',
    canonicalAr: 'ميلوكسيكام',
    englishVariants: ['Meloxicam'],
    arabicVariants: ['ميلوكسيكام'],
  },
  {
    canonicalEn: 'celecoxib',
    canonicalAr: 'سيليكوكسيب',
    englishVariants: ['Celecoxib'],
    arabicVariants: ['سيليكوكسيب'],
  },
  {
    canonicalEn: 'acetylsalicylic acid',
    canonicalAr: 'حمض أسيتيل ساليسيليك',
    englishVariants: ['Acetylsalicylic Acid', 'Aspirin'],
    arabicVariants: ['حمض أسيتيل ساليسيليك', 'أسبرين', 'اسبرين'],
  },
  {
    canonicalEn: 'amoxicillin',
    canonicalAr: 'أموكسيسيلين',
    englishVariants: ['Amoxicillin', 'Amoxycillin'],
    arabicVariants: ['أموكسيسيلين', 'اموكسيسيلين'],
  },
  {
    canonicalEn: 'clavulanic acid',
    canonicalAr: 'حمض كلافولانيك',
    englishVariants: ['Clavulanic Acid', 'Clavulanate'],
    arabicVariants: ['حمض كلافولانيك', 'كلافولانيك'],
  },
  {
    canonicalEn: 'ampicillin',
    canonicalAr: 'أمبيسيلين',
    englishVariants: ['Ampicillin'],
    arabicVariants: ['أمبيسيلين', 'امبيسيلين'],
  },
  {
    canonicalEn: 'sulbactam',
    canonicalAr: 'سولباكتام',
    englishVariants: ['Sulbactam'],
    arabicVariants: ['سولباكتام'],
  },
  {
    canonicalEn: 'flucloxacillin',
    canonicalAr: 'فلوكلوكساسيلين',
    englishVariants: ['Flucloxacillin'],
    arabicVariants: ['فلوكلوكساسيلين'],
  },
  {
    canonicalEn: 'azithromycin',
    canonicalAr: 'أزيثرومايسين',
    englishVariants: ['Azithromycin'],
    arabicVariants: ['أزيثرومايسين', 'ازيثرومايسين', 'ازيسرومايسين'],
  },
  {
    canonicalEn: 'clarithromycin',
    canonicalAr: 'كلاريثرومايسين',
    englishVariants: ['Clarithromycin'],
    arabicVariants: ['كلاريثرومايسين', 'كلاريسرومايسين'],
  },
  {
    canonicalEn: 'ciprofloxacin',
    canonicalAr: 'سيبروفلوكساسين',
    englishVariants: ['Ciprofloxacin'],
    arabicVariants: ['سيبروفلوكساسين'],
  },
  {
    canonicalEn: 'levofloxacin',
    canonicalAr: 'ليفوفلوكساسين',
    englishVariants: ['Levofloxacin'],
    arabicVariants: ['ليفوفلوكساسين'],
  },
  {
    canonicalEn: 'moxifloxacin',
    canonicalAr: 'موكسيفلوكساسين',
    englishVariants: ['Moxifloxacin'],
    arabicVariants: ['موكسيفلوكساسين'],
  },
  {
    canonicalEn: 'cefixime',
    canonicalAr: 'سيفيكسيم',
    englishVariants: ['Cefixime'],
    arabicVariants: ['سيفيكسيم'],
  },
  {
    canonicalEn: 'cefotaxime',
    canonicalAr: 'سيفوتاكسيم',
    englishVariants: ['Cefotaxime'],
    arabicVariants: ['سيفوتاكسيم'],
  },
  {
    canonicalEn: 'ceftriaxone',
    canonicalAr: 'سيفترياكسون',
    englishVariants: ['Ceftriaxone'],
    arabicVariants: ['سيفترياكسون'],
  },
  {
    canonicalEn: 'metronidazole',
    canonicalAr: 'ميترونيدازول',
    englishVariants: ['Metronidazole'],
    arabicVariants: ['ميترونيدازول', 'مترونيدازول'],
  },
  {
    canonicalEn: 'nifuroxazide',
    canonicalAr: 'نيفوروكسازيد',
    englishVariants: ['Nifuroxazide'],
    arabicVariants: ['نيفوروكسازيد'],
  },
  {
    canonicalEn: 'esomeprazole',
    canonicalAr: 'إيزوميبرازول',
    englishVariants: ['Esomeprazole'],
    arabicVariants: ['إيزوميبرازول', 'ايزوميبرازول'],
  },
  {
    canonicalEn: 'omeprazole',
    canonicalAr: 'أوميبرازول',
    englishVariants: ['Omeprazole'],
    arabicVariants: ['أوميبرازول', 'اوميبرازول'],
  },
  {
    canonicalEn: 'pantoprazole',
    canonicalAr: 'بانتوبرازول',
    englishVariants: ['Pantoprazole'],
    arabicVariants: ['بانتوبرازول'],
  },
  {
    canonicalEn: 'famotidine',
    canonicalAr: 'فاموتيدين',
    englishVariants: ['Famotidine'],
    arabicVariants: ['فاموتيدين'],
  },
  {
    canonicalEn: 'domperidone',
    canonicalAr: 'دومبيريدون',
    englishVariants: ['Domperidone'],
    arabicVariants: ['دومبيريدون'],
  },
  {
    canonicalEn: 'trimebutine',
    canonicalAr: 'تريميبوتين',
    englishVariants: ['Trimebutine'],
    arabicVariants: ['تريميبوتين'],
  },
  {
    canonicalEn: 'bisoprolol',
    canonicalAr: 'بيسوبرولول',
    englishVariants: ['Bisoprolol'],
    arabicVariants: ['بيسوبرولول', 'بيزوبرولول'],
  },
  {
    canonicalEn: 'amlodipine',
    canonicalAr: 'أملوديبين',
    englishVariants: ['Amlodipine'],
    arabicVariants: ['أملوديبين', 'املوديبين'],
  },
  {
    canonicalEn: 'valsartan',
    canonicalAr: 'فالسارتان',
    englishVariants: ['Valsartan'],
    arabicVariants: ['فالسارتان'],
  },
  {
    canonicalEn: 'losartan',
    canonicalAr: 'لوسارتان',
    englishVariants: ['Losartan'],
    arabicVariants: ['لوسارتان'],
  },
  {
    canonicalEn: 'candesartan',
    canonicalAr: 'كانديسارتان',
    englishVariants: ['Candesartan'],
    arabicVariants: ['كانديسارتان'],
  },
  {
    canonicalEn: 'atorvastatin',
    canonicalAr: 'أتورفاستاتين',
    englishVariants: ['Atorvastatin'],
    arabicVariants: ['أتورفاستاتين', 'اتورفاستاتين'],
  },
  {
    canonicalEn: 'rosuvastatin',
    canonicalAr: 'روزوفاستاتين',
    englishVariants: ['Rosuvastatin'],
    arabicVariants: ['روزوفاستاتين'],
  },
  {
    canonicalEn: 'clopidogrel',
    canonicalAr: 'كلوبيدوجريل',
    englishVariants: ['Clopidogrel'],
    arabicVariants: ['كلوبيدوجريل', 'كلوبيدوغريل'],
  },
  {
    canonicalEn: 'metformin',
    canonicalAr: 'ميتفورمين',
    englishVariants: ['Metformin'],
    arabicVariants: ['ميتفورمين', 'متفورمين'],
  },
  {
    canonicalEn: 'glimepiride',
    canonicalAr: 'جليميبرايد',
    englishVariants: ['Glimepiride'],
    arabicVariants: ['جليميبرايد', 'غليميبرايد'],
  },
  {
    canonicalEn: 'sitagliptin',
    canonicalAr: 'سيتاجليبتين',
    englishVariants: ['Sitagliptin'],
    arabicVariants: ['سيتاجليبتين'],
  },
  {
    canonicalEn: 'vildagliptin',
    canonicalAr: 'فيلداجليبتين',
    englishVariants: ['Vildagliptin'],
    arabicVariants: ['فيلداجليبتين'],
  },
  {
    canonicalEn: 'cetirizine',
    canonicalAr: 'سيتريزين',
    englishVariants: ['Cetirizine'],
    arabicVariants: ['سيتريزين', 'سيتيريزين'],
  },
  {
    canonicalEn: 'levocetirizine',
    canonicalAr: 'ليفوسيتريزين',
    englishVariants: ['Levocetirizine'],
    arabicVariants: ['ليفوسيتريزين'],
  },
  {
    canonicalEn: 'loratadine',
    canonicalAr: 'لوراتادين',
    englishVariants: ['Loratadine'],
    arabicVariants: ['لوراتادين'],
  },
  {
    canonicalEn: 'fexofenadine',
    canonicalAr: 'فيكسوفينادين',
    englishVariants: ['Fexofenadine'],
    arabicVariants: ['فيكسوفينادين'],
  },
  {
    canonicalEn: 'chlorpheniramine',
    canonicalAr: 'كلورفينيرامين',
    englishVariants: ['Chlorpheniramine'],
    arabicVariants: ['كلورفينيرامين'],
  },
  {
    canonicalEn: 'pseudoephedrine',
    canonicalAr: 'سودوإيفيدرين',
    englishVariants: ['Pseudoephedrine'],
    arabicVariants: ['سودوإيفيدرين', 'سودوافدرين'],
  },
  {
    canonicalEn: 'xylometazoline',
    canonicalAr: 'زايلوميتازولين',
    englishVariants: ['Xylometazoline'],
    arabicVariants: ['زايلوميتازولين', 'زيلوميتازولين'],
  },
  {
    canonicalEn: 'salbutamol',
    canonicalAr: 'سالبوتامول',
    englishVariants: ['Salbutamol', 'Albuterol'],
    arabicVariants: ['سالبوتامول'],
  },
  {
    canonicalEn: 'dexpanthenol',
    canonicalAr: 'ديكسبانثينول',
    englishVariants: ['Dexpanthenol'],
    arabicVariants: ['ديكسبانثينول'],
  },
  {
    canonicalEn: 'fusidic acid',
    canonicalAr: 'حمض الفيوسيديك',
    englishVariants: ['Fusidic Acid'],
    arabicVariants: ['حمض الفيوسيديك', 'فيوسيديك'],
  },
  {
    canonicalEn: 'benfotiamine',
    canonicalAr: 'بنفوتيامين',
    englishVariants: ['Benfotiamine'],
    arabicVariants: ['بنفوتيامين'],
  },
  {
    canonicalEn: 'cyanocobalamin',
    canonicalAr: 'سيانوكوبالامين',
    englishVariants: ['Cyanocobalamin', 'Vitamin B12'],
    arabicVariants: ['سيانوكوبالامين', 'فيتامين ب 12'],
  },
  {
    canonicalEn: 'levothyroxine',
    canonicalAr: 'ليفوثيروكسين',
    englishVariants: ['Levothyroxine'],
    arabicVariants: ['ليفوثيروكسين'],
  },
  {
    canonicalEn: 'dexamethasone',
    canonicalAr: 'ديكساميثازون',
    englishVariants: ['Dexamethasone'],
    arabicVariants: ['ديكساميثازون'],
  },
  {
    canonicalEn: 'prednisolone',
    canonicalAr: 'بريدنيزولون',
    englishVariants: ['Prednisolone'],
    arabicVariants: ['بريدنيزولون'],
  },
  {
    canonicalEn: 'fluconazole',
    canonicalAr: 'فلوكونازول',
    englishVariants: ['Fluconazole'],
    arabicVariants: ['فلوكونازول'],
  },
];

// Precompute normalized lookup indices for O(1) query and catalog expansion
const NORMALIZED_BRAND_MAP = new Map<string, VerifiedBrandAliasGroup>();
for (const group of VERIFIED_BRAND_ALIAS_GROUPS) {
  NORMALIZED_BRAND_MAP.set(normalizeDrugSearchText(group.canonicalEn), group);
  for (const v of [...group.englishVariants, ...group.arabicVariants]) {
    NORMALIZED_BRAND_MAP.set(normalizeDrugSearchText(v), group);
  }
}

const NORMALIZED_INGREDIENT_MAP = new Map<string, VerifiedIngredientAliasGroup>();
for (const group of VERIFIED_INGREDIENT_ALIAS_GROUPS) {
  NORMALIZED_INGREDIENT_MAP.set(normalizeDrugSearchText(group.canonicalEn), group);
  NORMALIZED_INGREDIENT_MAP.set(normalizeDrugSearchText(group.canonicalAr), group);
  for (const v of [...group.englishVariants, ...group.arabicVariants]) {
    NORMALIZED_INGREDIENT_MAP.set(normalizeDrugSearchText(v), group);
  }
}

/**
 * Expands a normalized user query into verified cross-language equivalent tokens/phrases
 * so searching "بندول" or "باراسيتامول" works seamlessly even against English-only or Arabic-only records.
 */
export function expandQueryWithVerifiedAliases(rawQuery: string): string[] {
  const norm = normalizeDrugSearchText(rawQuery);
  if (!norm) return [];

  const results = new Set<string>([norm]);

  const directBrand = NORMALIZED_BRAND_MAP.get(norm);
  if (directBrand) {
    for (const v of [...directBrand.englishVariants, ...directBrand.arabicVariants]) {
      results.add(normalizeDrugSearchText(v));
    }
  }

  const directIng = NORMALIZED_INGREDIENT_MAP.get(norm);
  if (directIng) {
    for (const v of [...directIng.englishVariants, ...directIng.arabicVariants]) {
      results.add(normalizeDrugSearchText(v));
    }
  }

  // Token-level verified replacement for compound queries like "بندول اكسترا" -> "panadol extra"
  const tokens = norm.split(' ').filter(Boolean);
  if (tokens.length >= 1) {
    const firstBrand = NORMALIZED_BRAND_MAP.get(tokens[0]);
    if (firstBrand) {
      const restTokens = tokens.slice(1);
      // Translate subvariant qualifiers if present
      const enRest = restTokens.map((t) => {
        const q = SUBVARIANT_QUALIFIERS.find(
          (sq) =>
            normalizeDrugSearchText(sq.en) === t ||
            sq.ar.some((a) => normalizeDrugSearchText(a) === t)
        );
        return q ? normalizeDrugSearchText(q.en) : t;
      });
      const arRest = restTokens.map((t) => {
        const q = SUBVARIANT_QUALIFIERS.find(
          (sq) =>
            normalizeDrugSearchText(sq.en) === t ||
            sq.ar.some((a) => normalizeDrugSearchText(a) === t)
        );
        return q ? normalizeDrugSearchText(q.ar[0]) : t;
      });

      for (const enVar of firstBrand.englishVariants) {
        results.add([normalizeDrugSearchText(enVar), ...enRest].join(' ').trim());
      }
      for (const arVar of firstBrand.arabicVariants) {
        results.add([normalizeDrugSearchText(arVar), ...arRest].join(' ').trim());
      }
    }
  }

  return Array.from(results).filter(Boolean);
}

export interface ExtractedPackageAndForm {
  strength: string;
  dosageForm: string;
  packageDescription: string;
  stripsPerBox: number | null;
  piecesPerStrip: number | null;
  packageReliable: boolean;
}

const STRENGTH_RE =
  /\b(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*(?:mg|mcg|ug|g|gm|iu|ml|%|مجم|ملجم|جم|مكجم)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:ml|مل))?)/gi;

const SOLID_STRIP_EN_RE =
  /\b(\d{1,3})\s*(?:f\.?c\.?\s*|sugar\s*c\.?\s*|s\.?r\.?\s*|e\.?r\.?\s*|x\.?r\.?\s*|chewable\s*|dispersible\s*|coated\s*)?(tablets?|tabs?\.?|caplets?|capsules?|caps?\.?)\b/i;
const SOLID_STRIP_AR_RE = /\b(\d{1,3})\s*(قرص|أقراص|اقراص|كبسولة|كبسوله|كبسول|كبسولات)\b/;

/**
 * Extracts dosage form, strength, human-readable package description, and CONSERVATIVE
 * stripsPerBox / piecesPerStrip (populated ONLY when mathematically exact and unambiguous).
 */
export function extractStructuredPackageAndForm(params: {
  englishName: string;
  arabicName: string;
  rawUnits?: string | number | null;
}): ExtractedPackageAndForm {
  const en = normalizeDigits(params.englishName || '').trim();
  const ar = normalizeDigits(params.arabicName || '').trim();
  const combined = `${en} ${ar}`;
  const enLower = en.toLowerCase();

  // 1. Strength extraction
  const strengthMatches = en.match(STRENGTH_RE) ?? ar.match(STRENGTH_RE) ?? [];
  const strength = strengthMatches
    .map((m) => m.replace(/\s+/g, ''))
    .slice(0, 2)
    .join(' + ');

  // 2. Dosage form classification
  let dosageForm = '';
  let isSolidOralStripCandidate = false;
  let isSingleContainerLiquidOrTopical = false;

  if (/\b(tablets?|tabs?\.?|caplets?)\b/i.test(enLower) || /(قرص|أقراص|اقراص)/.test(ar)) {
    dosageForm = 'أقراص';
    isSolidOralStripCandidate = true;
  } else if (/\b(capsules?|caps?\.?)\b/i.test(enLower) || /(كبسول|كبسولة|كبسولات)/.test(ar)) {
    dosageForm = 'كبسول';
    isSolidOralStripCandidate = true;
  } else if (/\b(syrup)\b/i.test(enLower) || /شراب/.test(ar)) {
    dosageForm = 'شراب';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(susp\.?|suspension)\b/i.test(enLower) || /معلق/.test(ar)) {
    dosageForm = 'شراب معلق';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(drops)\b/i.test(enLower) || /(نقط|قطرة)/.test(ar)) {
    dosageForm = 'نقط';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(amp\.?|ampoules?)\b/i.test(enLower) || /(أمبول|امبول|امبولات)/.test(ar)) {
    dosageForm = 'أمبول';
  } else if (/\b(vials?)\b/i.test(enLower) || /(فيال|ڤيال)/.test(ar)) {
    dosageForm = 'فيال';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(cream)\b/i.test(enLower) || /كريم/.test(ar)) {
    dosageForm = 'كريم';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(oint\.?|ointment)\b/i.test(enLower) || /مرهم/.test(ar)) {
    dosageForm = 'مرهم';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(gel)\b/i.test(enLower) || /جل/.test(ar)) {
    dosageForm = 'جل';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(spray|inhaler)\b/i.test(enLower) || /(بخاخ|سبراي)/.test(ar)) {
    dosageForm = 'بخاخ';
    isSingleContainerLiquidOrTopical = true;
  } else if (/\b(sachets?|eff\.?)\b/i.test(enLower) || /(فوار|كيس|أكياس|اكياس)/.test(ar)) {
    dosageForm = 'أكياس / فوار';
  } else if (/\b(supp\.?|suppositor(?:y|ies))\b/i.test(enLower) || /(لبوس|أقماع|اقماع)/.test(ar)) {
    dosageForm = 'لبوس';
  } else if (/\b(lotion|shampoo|wash)\b/i.test(enLower) || /(لوشن|شامبو|غسول)/.test(ar)) {
    dosageForm = 'موضعي / غسول';
    isSingleContainerLiquidOrTopical = true;
  }

  // 3. Conservative package structure extraction
  const unitsNum =
    params.rawUnits !== undefined && params.rawUnits !== null && String(params.rawUnits).trim() !== ''
      ? Number(String(params.rawUnits).trim())
      : NaN;
  const validUnits = Number.isInteger(unitsNum) && unitsNum >= 1 && unitsNum <= 20 ? unitsNum : null;

  let stripsPerBox: number | null = null;
  let piecesPerStrip: number | null = null;
  let packageReliable = false;
  let packageDescription = '';

  if (isSolidOralStripCandidate) {
    const enCountMatch = en.match(SOLID_STRIP_EN_RE);
    const arCountMatch = ar.match(SOLID_STRIP_AR_RE);
    const totalPieces = enCountMatch
      ? Number(enCountMatch[1])
      : arCountMatch
        ? Number(arCountMatch[1])
        : null;

    if (
      validUnits !== null &&
      totalPieces !== null &&
      totalPieces >= validUnits &&
      totalPieces % validUnits === 0
    ) {
      const perStrip = totalPieces / validUnits;
      if (perStrip >= 1 && perStrip <= 60) {
        stripsPerBox = validUnits;
        piecesPerStrip = perStrip;
        packageReliable = true;
        const unitLabel = dosageForm === 'كبسول' ? 'كبسولة' : 'قرص';
        packageDescription =
          validUnits > 1
            ? `${totalPieces} ${unitLabel} (${validUnits} شريط × ${perStrip})`
            : `${totalPieces} ${unitLabel}`;
      }
    } else if (totalPieces !== null) {
      const unitLabel = dosageForm === 'كبسول' ? 'كبسولة' : 'قرص';
      packageDescription = `${totalPieces} ${unitLabel}`;
    }
  } else if (isSingleContainerLiquidOrTopical && (validUnits === 1 || validUnits === null)) {
    const volMatch = combined.match(/\b(\d+(?:\.\d+)?\s*(?:ml|gm|g|مل|جم))\b/i);
    if (validUnits === 1) {
      stripsPerBox = 1;
      piecesPerStrip = 1;
      packageReliable = true;
    }
    if (volMatch) {
      packageDescription = volMatch[1].replace(/\s+/g, ' ').trim();
    } else if (dosageForm) {
      packageDescription = `عبوة ${dosageForm}`;
    }
  } else {
    const ampOrSachMatch =
      en.match(/\b(\d{1,3})\s*(?:amp\.?|ampoules?|sachets?|supp\.?)\b/i) ??
      ar.match(/\b(\d{1,3})\s*(?:أمبول|امبول|امبولات|كيس|أكياس|اكياس|لبوس|اقماع|أقماع)\b/);
    if (ampOrSachMatch && dosageForm) {
      packageDescription = `${ampOrSachMatch[1]} ${dosageForm}`;
    }
  }

  return {
    strength,
    dosageForm,
    packageDescription,
    stripsPerBox,
    piecesPerStrip,
    packageReliable,
  };
}

/**
 * Generates verified aliases and Arabic active-ingredient translations for a catalog medicine record.
 * Strictly preserves package/strength identity — aliases represent the brand/ingredient tokens of THIS record.
 */
export function deriveVerifiedAliasesForCatalogRecord(params: {
  englishName: string;
  arabicName: string;
  activeIngredient: string;
}): {
  aliases: CatalogVerifiedAlias[];
  activeIngredientAr: string;
  normalizedSearchText: string;
} {
  const aliasMap = new Map<string, CatalogVerifiedAlias>();
  const addAlias = (alias: string, aliasType: CatalogVerifiedAlias['aliasType']) => {
    const clean = alias.trim();
    if (!clean) return;
    const norm = normalizeDrugSearchText(clean);
    if (!norm) return;
    const key = `${norm}:${aliasType}`;
    if (!aliasMap.has(key)) {
      aliasMap.set(key, { alias: clean, normalizedAlias: norm, aliasType });
    }
  };

  if (params.arabicName.trim()) {
    addAlias(params.arabicName, 'OFFICIAL_AR');
  }
  if (params.englishName.trim()) {
    addAlias(params.englishName, 'OFFICIAL_EN');
  }

  const normEn = normalizeDrugSearchText(params.englishName);
  const normAr = normalizeDrugSearchText(params.arabicName);
  const enTokens = normEn.split(' ').filter(Boolean);
  const arTokens = normAr.split(' ').filter(Boolean);

  // Match verified brand groups against leading brand token(s)
  for (const group of VERIFIED_BRAND_ALIAS_GROUPS) {
    const groupKeyTokens = normalizeDrugSearchText(group.canonicalEn).split(' ');
    const matchesEnPrefix =
      groupKeyTokens.length <= enTokens.length &&
      groupKeyTokens.every((t, idx) => enTokens[idx] === t);
    const matchesArPrefix = group.arabicVariants.some((arVar) => {
      const arVarTokens = normalizeDrugSearchText(arVar).split(' ');
      return (
        arVarTokens.length <= arTokens.length &&
        arVarTokens.every((t, idx) => arTokens[idx] === t)
      );
    });

    if (matchesEnPrefix || matchesArPrefix) {
      for (const enVar of group.englishVariants) {
        addAlias(enVar, 'VERIFIED_BRAND_EN');
      }
      for (const arVar of group.arabicVariants) {
        addAlias(arVar, 'VERIFIED_BRAND_AR');
      }

      // Also generate verified brand + qualifier phrases (e.g. "بندول إكسترا", "بنادول إكسترا", "بانادول إكسترا")
      for (const qual of SUBVARIANT_QUALIFIERS) {
        const qualEnNorm = normalizeDrugSearchText(qual.en);
        const hasQual =
          enTokens.includes(qualEnNorm) ||
          qual.ar.some((qa) => arTokens.includes(normalizeDrugSearchText(qa)));
        if (hasQual) {
          for (const arVar of group.arabicVariants) {
            for (const qa of qual.ar) {
              addAlias(`${arVar} ${qa}`, 'PHONETIC_VERIFIED');
            }
          }
          for (const enVar of group.englishVariants) {
            addAlias(`${enVar} ${qual.en}`, 'VERIFIED_BRAND_EN');
          }
        }
      }
    }
  }

  // Match verified active ingredients (supports multi-ingredient combinations like "paracetamol+caffeine")
  const normActive = normalizeDrugSearchText(params.activeIngredient);
  const arIngredientsFound: string[] = [];

  if (normActive) {
    for (const ingGroup of VERIFIED_INGREDIENT_ALIAS_GROUPS) {
      const ingNormEn = normalizeDrugSearchText(ingGroup.canonicalEn);
      const ingNormAr = normalizeDrugSearchText(ingGroup.canonicalAr);
      if (
        normActive.includes(ingNormEn) ||
        normActive.includes(ingNormAr) ||
        ingGroup.englishVariants.some((v) => normActive.includes(normalizeDrugSearchText(v)))
      ) {
        arIngredientsFound.push(ingGroup.canonicalAr);
        for (const enIng of ingGroup.englishVariants) {
          addAlias(enIng, 'ACTIVE_INGREDIENT_EN');
        }
        for (const arIng of ingGroup.arabicVariants) {
          addAlias(arIng, 'ACTIVE_INGREDIENT_AR');
        }
      }
    }
  }

  const aliases = Array.from(aliasMap.values());
  const activeIngredientAr = Array.from(new Set(arIngredientsFound)).join(' + ');

  const brandSig = extractPhoneticSignature(`${params.englishName} ${params.arabicName}`, {
    maxWords: 6,
    minSkeletonLen: 3,
  });
  const activeSig = extractPhoneticSignature(params.activeIngredient, {
    minSkeletonLen: 4,
  });

  const searchBag = [
    normAr,
    normEn,
    normActive,
    normalizeDrugSearchText(activeIngredientAr),
    ...aliases.map((a) => a.normalizedAlias),
    ...brandSig.phoneticTokens,
    ...brandSig.skeletonTokens,
    ...activeSig.phoneticTokens,
    ...activeSig.skeletonTokens,
  ]
    .filter(Boolean)
    .join(' ');

  const dedupedTokens = Array.from(new Set(searchBag.split(' ').filter(Boolean))).join(' ');

  return {
    aliases,
    activeIngredientAr,
    normalizedSearchText: dedupedTokens,
  };
}

/**
 * Splits a bilingual display name like "بنادول إكسترا - Panadol Extra" into Arabic and English parts.
 */
export function splitBilingualName(rawName: string): { arabicName: string; englishName: string } {
  const parts = rawName.split(/\s+-\s+/);
  if (parts.length >= 2) {
    const firstHasArabic = /[\u0600-\u06FF]/.test(parts[0]);
    if (firstHasArabic) {
      return {
        arabicName: parts[0].trim(),
        englishName: parts.slice(1).join(' - ').trim(),
      };
    }
    return {
      englishName: parts[0].trim(),
      arabicName: parts.slice(1).join(' - ').trim(),
    };
  }
  const hasAr = /[\u0600-\u06FF]/.test(rawName);
  const hasEn = /[A-Za-z]/.test(rawName);
  return {
    arabicName: hasAr ? rawName.trim() : '',
    englishName: hasEn ? rawName.trim() : '',
  };
}

/**
 * Built-in verified Egyptian fallback catalog items (available immediately offline even before cloud delta sync).
 * Includes distinct Panadol variants & core Egyptian medicines so variant differentiation works out-of-the-box.
 */
export function buildBuiltInCentralCatalogItems(nowIso = '2026-12-01T00:00:00.000Z'): CentralCatalogItem[] {
  const fromSeeds: CentralCatalogItem[] = EGYPTIAN_DRUG_TEMPLATES.map((tpl) => {
    const { arabicName, englishName } = splitBilingualName(tpl.name);
    const pkg = extractStructuredPackageAndForm({
      englishName: englishName || tpl.name,
      arabicName: arabicName || tpl.name,
      rawUnits: tpl.stripsPerBox,
    });
    const derived = deriveVerifiedAliasesForCatalogRecord({
      englishName: englishName || tpl.name,
      arabicName: arabicName || tpl.name,
      activeIngredient: tpl.activeIngredient,
    });

    const packageDescription =
      pkg.packageDescription ||
      (tpl.stripsPerBox > 1
        ? `${tpl.stripsPerBox * tpl.piecesPerStrip} قرص (${tpl.stripsPerBox} شريط × ${tpl.piecesPerStrip})`
        : tpl.piecesPerStrip > 1
          ? `${tpl.piecesPerStrip} قرص`
          : 'عبوة كاملة');

    return {
      id: `seed-${tpl.key}`,
      arabicName: arabicName || tpl.name,
      englishName: englishName || tpl.name,
      displayName: tpl.name,
      activeIngredient: tpl.activeIngredient,
      activeIngredientAr: derived.activeIngredientAr,
      barcode: tpl.barcode,
      barcodeValid: true,
      strength: pkg.strength,
      dosageForm: pkg.dosageForm || (tpl.stripsPerBox > 1 ? 'أقراص' : 'عبوة'),
      packageDescription,
      stripsPerBox: tpl.stripsPerBox,
      piecesPerStrip: tpl.piecesPerStrip,
      packageReliable: true,
      manufacturer: tpl.manufacturer,
      category: tpl.category,
      referencePrice: tpl.defaultBoxSalePrice,
      verifiedAliases: derived.aliases.map((a) => a.alias),
      normalizedSearchText: derived.normalizedSearchText,
      source: 'verified-seed',
      catalogVersion: 1,
      updatedAt: nowIso,
    };
  });

  const extraVariants: Array<{
    id: string;
    arabicName: string;
    englishName: string;
    activeIngredient: string;
    barcode: string;
    stripsPerBox: number;
    piecesPerStrip: number;
    manufacturer: string;
    category: string;
    referencePrice: number;
  }> = [
    {
      id: 'seed-panadol-advance-24',
      arabicName: 'بانادول أدفانس 500 مجم 24 قرص',
      englishName: 'Panadol Advance 500mg 24 Tablets',
      activeIngredient: 'Paracetamol 500mg',
      barcode: '6221025048233',
      stripsPerBox: 2,
      piecesPerStrip: 12,
      manufacturer: 'GSK / Haleon',
      category: 'مسكنات وخافض حرارة',
      referencePrice: 46,
    },
    {
      id: 'seed-panadol-advance-48',
      arabicName: 'بانادول أدفانس 500 مجم 48 قرص',
      englishName: 'Panadol Advance 500mg 48 Tablets',
      activeIngredient: 'Paracetamol 500mg',
      barcode: '6222010611333',
      stripsPerBox: 4,
      piecesPerStrip: 12,
      manufacturer: 'GSK / Haleon',
      category: 'مسكنات وخافض حرارة',
      referencePrice: 92,
    },
    {
      id: 'seed-panadol-extra-48',
      arabicName: 'بنادول إكسترا أوبتيزورب 48 قرص',
      englishName: 'Panadol Extra Optizorb 48 Tablets',
      activeIngredient: 'Paracetamol 500mg + Caffeine 65mg',
      barcode: '6222010611487',
      stripsPerBox: 4,
      piecesPerStrip: 12,
      manufacturer: 'GSK / Haleon',
      category: 'مسكنات وخافض حرارة',
      referencePrice: 116,
    },
    {
      id: 'seed-panadol-baby-100ml',
      arabicName: 'بانادول بيبي 120مجم/5مل شراب معلق 100 مل',
      englishName: 'Panadol Baby 120mg/5ml Suspension 100ml',
      activeIngredient: 'Paracetamol 120mg/5ml',
      barcode: '6223013532717',
      stripsPerBox: 1,
      piecesPerStrip: 1,
      manufacturer: 'Haleon',
      category: 'أدوية أطفال',
      referencePrice: 53,
    },
    {
      id: 'seed-panadol-cold-flu-20',
      arabicName: 'بانادول كولد أند فلو 20 قرص',
      englishName: 'Panadol Acute Head Cold 20 Tablets',
      activeIngredient: 'Paracetamol + Pseudoephedrine + Brompheniramine',
      barcode: '6223013532250',
      stripsPerBox: 2,
      piecesPerStrip: 10,
      manufacturer: 'GSK / Haleon',
      category: 'برد وأنفلونزا',
      referencePrice: 62,
    },
    {
      id: 'seed-concor-10',
      arabicName: 'كونكور 10 مجم 30 قرص',
      englishName: 'Concor 10mg 30 Tablets',
      activeIngredient: 'Bisoprolol 10mg',
      barcode: '6221025032362',
      stripsPerBox: 3,
      piecesPerStrip: 10,
      manufacturer: 'Merck',
      category: 'ضغط وقلب وأمراض مزمنة',
      referencePrice: 99,
    },
  ];

  for (const v of extraVariants) {
    const pkg = extractStructuredPackageAndForm({
      englishName: v.englishName,
      arabicName: v.arabicName,
      rawUnits: v.stripsPerBox,
    });
    const derived = deriveVerifiedAliasesForCatalogRecord({
      englishName: v.englishName,
      arabicName: v.arabicName,
      activeIngredient: v.activeIngredient,
    });

    fromSeeds.push({
      id: v.id,
      arabicName: v.arabicName,
      englishName: v.englishName,
      displayName: `${v.arabicName} - ${v.englishName}`,
      activeIngredient: v.activeIngredient,
      activeIngredientAr: derived.activeIngredientAr,
      barcode: v.barcode,
      barcodeValid: true,
      strength: pkg.strength,
      dosageForm: pkg.dosageForm,
      packageDescription:
        pkg.packageDescription ||
        (v.stripsPerBox > 1
          ? `${v.stripsPerBox * v.piecesPerStrip} قرص (${v.stripsPerBox} شريط × ${v.piecesPerStrip})`
          : 'عبوة كاملة'),
      stripsPerBox: v.stripsPerBox,
      piecesPerStrip: v.piecesPerStrip,
      packageReliable: true,
      manufacturer: v.manufacturer,
      category: v.category,
      referencePrice: v.referencePrice,
      verifiedAliases: derived.aliases.map((a) => a.alias),
      normalizedSearchText: derived.normalizedSearchText,
      source: 'verified-seed',
      catalogVersion: 1,
      updatedAt: nowIso,
    });
  }

  return fromSeeds;
}

/**
 * Converts an existing pharmacy Product into a searchable catalog-shaped representation
 * enriched with verified brand and active-ingredient aliases for offline local search.
 */
export function buildSearchableViewForPharmacyProduct(product: Product): CentralCatalogItem {
  const { arabicName, englishName } = splitBilingualName(product.name);
  const pkg = extractStructuredPackageAndForm({
    englishName: englishName || product.name,
    arabicName: arabicName || product.name,
    rawUnits: product.stripsPerBox,
  });
  const derived = deriveVerifiedAliasesForCatalogRecord({
    englishName: englishName || product.name,
    arabicName: arabicName || product.name,
    activeIngredient: product.activeIngredient,
  });

  const packageDescription =
    pkg.packageDescription ||
    (product.stripsPerBox > 1
      ? `${product.stripsPerBox} شريط × ${product.piecesPerStrip} قرص`
      : product.piecesPerStrip > 1
        ? `${product.piecesPerStrip} قرص`
        : 'عبوة كاملة');

  return {
    id: product.catalogId || `local-${product.id}`,
    arabicName: arabicName || product.name,
    englishName: englishName || product.name,
    displayName: product.name,
    activeIngredient: product.activeIngredient,
    activeIngredientAr: derived.activeIngredientAr,
    barcode: product.barcode,
    barcodeValid: Boolean(product.barcode),
    strength: pkg.strength,
    dosageForm: pkg.dosageForm,
    packageDescription,
    stripsPerBox: product.stripsPerBox,
    piecesPerStrip: product.piecesPerStrip,
    packageReliable: true,
    manufacturer: product.manufacturer,
    category: product.category,
    referencePrice: product.defaultBoxSalePrice,
    verifiedAliases: derived.aliases.map((a) => a.alias),
    normalizedSearchText: derived.normalizedSearchText,
    source: 'pharmacy-local',
    catalogVersion: 0,
    updatedAt: product.updatedAt,
  };
}
