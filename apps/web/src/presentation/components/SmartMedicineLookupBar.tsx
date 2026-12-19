import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Camera,
  CheckCircle2,
  Edit3,
  Loader2,
  Search,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  isLikelyBarcodeQuery,
  parseScannedBarcode,
  type ParsedBarcodeResult,
  type Product,
  type UnifiedMedicineSearchResult,
} from '@pharma/shared-domain';
import {
  CatalogSearchService,
  type SearchExecutionMode,
} from '../../application/CatalogSearchService';
import { useHardwareBarcodeScanner } from '../../infrastructure/scanner/useHardwareScanner';
import { playScanBeep } from '../../infrastructure/scanner/audioFeedback';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';

export const SMART_SEARCH_DEBOUNCE_MS = 170;
export const SMART_SEARCH_MIN_CHARS = 2;
export const SMART_SEARCH_LIMIT = 7;

interface SmartMedicineLookupBarProps {
  pharmacyId: string;
  pharmacyProducts: Product[];
  initialBarcodeOrQuery?: string;
  onSelectSuggestion: (
    result: UnifiedMedicineSearchResult,
    parsedScan?: ParsedBarcodeResult
  ) => void;
  onContinueManualEntry: (draft: { rawQuery: string; parsedBarcode: ParsedBarcodeResult }) => void;
  onOpenCameraScanner: () => void;
}

export const SmartMedicineLookupBar: React.FC<SmartMedicineLookupBarProps> = ({
  pharmacyId,
  pharmacyProducts,
  initialBarcodeOrQuery = '',
  onSelectSuggestion,
  onContinueManualEntry,
  onOpenCameraScanner,
}) => {
  const { locale } = useApp();
  const [query, setQuery] = useState(initialBarcodeOrQuery);
  const [results, setResults] = useState<UnifiedMedicineSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(Boolean(initialBarcodeOrQuery));
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [searchMode, setSearchMode] = useState<SearchExecutionMode>('ONLINE');
  const [externalFailed, setExternalFailed] = useState(false);
  const [hasSearchedCurrentQuery, setHasSearchedCurrentQuery] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const lastProcessedScanRef = useRef<{ code: string; timestamp: number }>({
    code: '',
    timestamp: 0,
  });

  const executeLookup = useCallback(
    async (rawText: string, options?: { fromBarcodeScan?: boolean }) => {
      const trimmed = rawText.trim();
      const parsedBc = parseScannedBarcode(trimmed);

      if (!trimmed || (!parsedBc.isBarcode && trimmed.length < SMART_SEARCH_MIN_CHARS)) {
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        setResults([]);
        setIsLoading(false);
        setHasSearchedCurrentQuery(false);
        return;
      }

      // Cancel any in-flight outdated network request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const seq = ++requestSeqRef.current;

      setIsLoading(true);
      setIsOpen(true);

      try {
        const res = await CatalogSearchService.searchMedicines({
          pharmacyId,
          query: trimmed,
          pharmacyProducts,
          limit: SMART_SEARCH_LIMIT,
          signal: controller.signal,
        });

        // Strict stale-response guard: never let an older response overwrite a newer query!
        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }

        setResults(res.results);
        setSearchMode(res.mode);
        setExternalFailed(res.externalFailed);
        setHasSearchedCurrentQuery(true);
        setActiveIndex(res.results.length > 0 ? 0 : -1);

        // If triggered by an explicit complete barcode scan and there is 1 unambiguous exact barcode match,
        // select it immediately without requiring an extra click!
        if (
          options?.fromBarcodeScan &&
          res.parsedBarcode.isBarcode &&
          res.results.length === 1 &&
          res.results[0].matchTier === 'EXACT_BARCODE'
        ) {
          onSelectSuggestion(res.results[0], res.parsedBarcode);
          setIsOpen(false);
        } else if (options?.fromBarcodeScan && res.parsedBarcode.isBarcode && res.results.length === 0) {
          // Preserve scanned barcode immediately for manual entry!
          onContinueManualEntry({
            rawQuery: trimmed,
            parsedBarcode: res.parsedBarcode,
          });
        }
      } catch (err) {
        if (
          seq !== requestSeqRef.current ||
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setResults([]);
        setExternalFailed(true);
        setHasSearchedCurrentQuery(true);
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [pharmacyId, pharmacyProducts, onSelectSuggestion, onContinueManualEntry]
  );

  const handleBarcodeReceived = useCallback(
    (rawBarcode: string) => {
      const clean = rawBarcode.trim();
      if (!clean) return;

      // Prevent duplicate lookup requests from rapid double-triggers on USB/Bluetooth scanners
      const now = Date.now();
      if (
        lastProcessedScanRef.current.code === clean &&
        now - lastProcessedScanRef.current.timestamp < 750
      ) {
        return;
      }
      lastProcessedScanRef.current = { code: clean, timestamp: now };

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      playScanBeep();
      setQuery(clean);
      void executeLookup(clean, { fromBarcodeScan: true });
    },
    [executeLookup]
  );

  // Capture external USB / Bluetooth HID scanner even when focus is outside the search input inside the modal
  useHardwareBarcodeScanner(handleBarcodeReceived, true);

  // Initial prefilled barcode lookup (e.g. when modal was opened from camera scan)
  useEffect(() => {
    if (initialBarcodeOrQuery.trim()) {
      setQuery(initialBarcodeOrQuery);
      const isBc = isLikelyBarcodeQuery(initialBarcodeOrQuery);
      void executeLookup(initialBarcodeOrQuery, { fromBarcodeScan: isBc });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBarcodeOrQuery]);

  // Debounced search-as-you-type (170ms)
  const handleInputChange = (val: string) => {
    setQuery(val);
    setHasSearchedCurrentQuery(false);

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = val.trim();
    if (!trimmed || (!isLikelyBarcodeQuery(trimmed) && trimmed.length < SMART_SEARCH_MIN_CHARS)) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      setResults([]);
      setIsLoading(false);
      setIsOpen(false);
      return;
    }

    setIsOpen(true);
    debounceTimerRef.current = window.setTimeout(() => {
      void executeLookup(trimmed);
    }, SMART_SEARCH_DEBOUNCE_MS);
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Never submit the parent medicine form when pressing Enter inside the lookup input (e.g. USB scanner Enter!)
      e.preventDefault();
      e.stopPropagation();

      const trimmed = query.trim();
      if (!trimmed) return;

      if (isLikelyBarcodeQuery(trimmed)) {
        handleBarcodeReceived(trimmed);
        return;
      }

      if (isOpen && results.length > 0 && activeIndex >= 0 && activeIndex < results.length) {
        onSelectSuggestion(results[activeIndex], parseScannedBarcode(trimmed));
        setIsOpen(false);
        return;
      }

      if (trimmed.length >= SMART_SEARCH_MIN_CHARS) {
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void executeLookup(trimmed);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      if (results.length > 0) {
        e.preventDefault();
        setIsOpen(true);
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (results.length > 0) {
        e.preventDefault();
        setIsOpen(true);
        setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
      }
    }
  };

  const trimmedQuery = query.trim();
  const showDropdown =
    isOpen &&
    trimmedQuery.length > 0 &&
    (isLikelyBarcodeQuery(trimmedQuery) || trimmedQuery.length >= SMART_SEARCH_MIN_CHARS);

  return (
    <div
      ref={containerRef}
      className="relative bg-brand-50/70 border border-brand-200 rounded-lg p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label
          htmlFor="smart-medicine-lookup-input"
          className="text-xs font-extrabold text-brand-950 flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-brand-700 shrink-0" />
          <span>
            {t(
              locale,
              'بحث ذكي وتعبئة تلقائية (الاسم عربي/إنجليزي، المادة الفعالة، أو الباركود)',
              'Smart lookup & auto-fill (name, active ingredient, or barcode)'
            )}
          </span>
        </label>

        {searchMode === 'OFFLINE' && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-ps-dark text-white text-[10px] font-bold">
            <WifiOff className="w-3 h-3 text-amber-300" />
            <span>{t(locale, 'بحث محلي أوفلاين', 'Offline local')}</span>
          </span>
        )}
        {searchMode === 'LOCAL_FALLBACK' && externalFailed && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-bold">
            <AlertCircle className="w-3 h-3 text-amber-700" />
            <span>{t(locale, 'نتائج محلية (تعذر الاتصال)', 'Local results (server unreachable)')}</span>
          </span>
        )}
      </div>

      <div className="flex gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-brand-700 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            id="smart-medicine-lookup-input"
            type="text"
            autoComplete="off"
            value={query}
            onFocus={() => {
              if (results.length > 0 || hasSearchedCurrentQuery) {
                setIsOpen(true);
              }
            }}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t(
              locale,
              'امسح الباركود أو اكتب: بندول، بنادول، Panadol، باراسيتامول...',
              'Scan barcode or type: Panadol, Paracetamol...'
            )}
            className="w-full min-h-[44px] ps-9 pe-9 py-2 rounded-lg bg-white border border-ps-strong text-xs sm:text-sm font-bold text-ps-navy placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />
          {isLoading ? (
            <Loader2 className="w-4 h-4 text-brand-600 animate-spin absolute end-3 top-1/2 -translate-y-1/2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setIsOpen(false);
                  setHasSearchedCurrentQuery(false);
                  inputRef.current?.focus();
                }}
                aria-label={t(locale, 'مسح البحث الذكي', 'Clear lookup')}
                className="absolute end-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-ps-navy"
              >
                <X className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={onOpenCameraScanner}
          className="ps-btn-navy min-h-[44px] px-3 shrink-0 text-xs"
          title={t(locale, 'مسح الباركود بالكاميرا', 'Scan barcode')}
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{t(locale, 'كاميرا', 'Camera')}</span>
        </button>
      </div>

      {/* Instant Search Suggestions Dropdown */}
      {showDropdown && (
        <div
          role="listbox"
          aria-label={t(locale, 'اقتراحات الأدوية المطابقة', 'Matching medicines')}
          className="z-30 w-full bg-white rounded-lg border border-ps-strong shadow-ps-elevated overflow-hidden divide-y divide-ps-border max-h-72 overflow-y-auto"
        >
          {results.map((item, idx) => {
            const isSelected = idx === activeIndex;
            const isExisting = Boolean(item.existingProduct);

            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onSelectSuggestion(item, parseScannedBarcode(trimmedQuery));
                  setIsOpen(false);
                }}
                className={`w-full text-start px-3.5 py-2.5 transition-colors flex flex-col gap-1 ${
                  isSelected ? 'bg-brand-50' : 'hover:bg-ps-recessed'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-extrabold text-xs sm:text-sm text-ps-navy leading-snug">
                    {item.displayName}
                  </div>
                  {isExisting ? (
                    <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-950 border border-emerald-300 text-[10px] font-extrabold">
                      <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                      <span>{t(locale, 'مسجل بصيدليتك', 'In Stock')}</span>
                    </span>
                  ) : (
                    <span className="shrink-0 px-2 py-0.5 rounded bg-ps-recessed text-ps-muted border border-ps-border text-[10px] font-bold">
                      {t(locale, 'دليل الأدوية', 'Catalog')}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 font-semibold">
                  {item.activeIngredient && (
                    <span className="text-brand-800 font-bold">{item.activeIngredient}</span>
                  )}
                  {item.dosageForm && (
                    <span className="px-1.5 py-0.5 rounded bg-ps-recessed text-ps-navy border border-ps-border/70">
                      {item.dosageForm}
                    </span>
                  )}
                  {item.packageDescription && (
                    <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 ps-num">
                      {item.packageDescription}
                    </span>
                  )}
                  {item.manufacturer && <span>• {item.manufacturer}</span>}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-ps-muted ps-num">
                  <span className="inline-flex items-center gap-1">
                    <Barcode className="w-3 h-3 text-slate-400" />
                    <span className="ps-stamp">{item.barcode || '—'}</span>
                  </span>

                  {isExisting && item.existingProduct ? (
                    <span className="font-extrabold text-emerald-800">
                      {t(locale, 'سعرك:', 'Saved price:')} {item.existingProduct.defaultBoxSalePrice}{' '}
                      {t(locale, 'ج.م', 'EGP')}
                    </span>
                  ) : item.suggestedPublicPrice ? (
                    <span className="font-bold text-ps-navy">
                      {t(locale, 'استرشادي:', 'Ref price:')} {item.suggestedPublicPrice}{' '}
                      {t(locale, 'ج.م', 'EGP')}
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}

          {!isLoading && hasSearchedCurrentQuery && results.length === 0 && (
            <div className="p-3.5 text-center space-y-1.5 bg-ps-recessed">
              <div className="text-xs font-extrabold text-ps-navy">
                {t(
                  locale,
                  `لا توجد نتائج مطابقة لـ «${trimmedQuery}» في الدليل المتاح`,
                  `No matches for "${trimmedQuery}" in catalog`
                )}
              </div>
              <p className="text-[11px] text-ps-muted">
                {t(
                  locale,
                  'يمكنك متابعة تسجيل الصنف يدوياً فوراً مع الاحتفاظ بالبيانات المكتوبة.',
                  'Continue below to register this medicine manually.'
                )}
              </p>
            </div>
          )}

          {hasSearchedCurrentQuery && (
            <button
              type="button"
              onClick={() => {
                onContinueManualEntry({
                  rawQuery: trimmedQuery,
                  parsedBarcode: parseScannedBarcode(trimmedQuery),
                });
                setIsOpen(false);
              }}
              className="w-full px-3.5 py-2.5 bg-ps-recessed hover:bg-slate-200/70 text-brand-800 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t(locale, 'متابعة الإدخال اليدوي في النموذج أدناه', 'Continue manual entry below')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
