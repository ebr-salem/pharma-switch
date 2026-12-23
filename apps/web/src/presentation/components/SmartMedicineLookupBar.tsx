import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Camera,
  CheckCircle2,
  Edit3,
  WifiOff,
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
import { Badge, Button, SearchInput } from './ui';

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

        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }

        setResults(res.results);
        setSearchMode(res.mode);
        setExternalFailed(res.externalFailed);
        setHasSearchedCurrentQuery(true);
        setActiveIndex(res.results.length > 0 ? 0 : -1);

        if (
          options?.fromBarcodeScan &&
          res.parsedBarcode.isBarcode &&
          res.results.length === 1 &&
          res.results[0].matchTier === 'EXACT_BARCODE'
        ) {
          onSelectSuggestion(res.results[0], res.parsedBarcode);
          setIsOpen(false);
        } else if (options?.fromBarcodeScan && res.parsedBarcode.isBarcode && res.results.length === 0) {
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

  useHardwareBarcodeScanner(handleBarcodeReceived, true);

  useEffect(() => {
    if (initialBarcodeOrQuery.trim()) {
      setQuery(initialBarcodeOrQuery);
      const isBc = isLikelyBarcodeQuery(initialBarcodeOrQuery);
      void executeLookup(initialBarcodeOrQuery, { fromBarcodeScan: isBc });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBarcodeOrQuery]);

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
    <div ref={containerRef} className="relative space-y-2 pb-4 border-b border-border">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label
          htmlFor="smart-medicine-lookup-input"
          className="text-[13px] font-medium text-ink-primary"
        >
          {t(
            locale,
            'البحث في الدليل أو مسح الباركود للتعبئة التلقائية',
            'Search catalog or scan barcode to auto-fill'
          )}
        </label>

        {searchMode === 'OFFLINE' && (
          <Badge tone="neutral" icon={<WifiOff className="w-3 h-3" />}>
            {t(locale, 'بحث محلي أوفلاين', 'Offline local')}
          </Badge>
        )}
        {searchMode === 'LOCAL_FALLBACK' && externalFailed && (
          <Badge tone="warning" icon={<AlertCircle className="w-3 h-3" />}>
            {t(locale, 'نتائج محلية', 'Local fallback')}
          </Badge>
        )}
      </div>

      <div className="flex gap-2">
        <SearchInput
          ref={inputRef}
          id="smart-medicine-lookup-input"
          value={query}
          loading={isLoading}
          onValueChange={handleInputChange}
          onClear={() => {
            setResults([]);
            setIsOpen(false);
            setHasSearchedCurrentQuery(false);
            inputRef.current?.focus();
          }}
          onFocus={() => {
            if (results.length > 0 || hasSearchedCurrentQuery) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          clearLabel={t(locale, 'مسح البحث', 'Clear lookup')}
          containerClassName="flex-1"
          placeholder={t(
            locale,
            'بندول، Panadol، باراسيتامول، أو الباركود...',
            'Panadol, Paracetamol, or barcode...'
          )}
        />

        <Button
          variant="secondary"
          className="px-3 shrink-0"
          onClick={onOpenCameraScanner}
          aria-label={t(locale, 'مسح الباركود بالكاميرا', 'Scan barcode')}
          icon={<Camera className="w-4 h-4 text-ink-secondary" />}
        >
          <span className="hidden sm:inline">{t(locale, 'كاميرا', 'Camera')}</span>
        </Button>
      </div>

      {/* Instant Search Suggestions Panel — Hairline-ruled, crisp hierarchy */}
      {showDropdown && (
        <div
          role="listbox"
          aria-label={t(locale, 'اقتراحات الأدوية المطابقة', 'Matching medicines')}
          className="z-30 w-full bg-surface rounded-lg border border-border-strong shadow-ps-elevated overflow-hidden divide-y divide-border max-h-72 overflow-y-auto"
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
                  isSelected ? 'bg-primary-soft' : 'hover:bg-subtle/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-sm text-ink-primary leading-snug">
                    {item.displayName}
                  </span>
                  {isExisting ? (
                    <Badge tone="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                      {t(locale, 'مسجل بصيدليتك', 'In Stock')}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">{t(locale, 'دليل', 'Catalog')}</Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-secondary">
                  {item.activeIngredient && (
                    <span className="text-primary font-medium">{item.activeIngredient}</span>
                  )}
                  {item.dosageForm && <span>• {item.dosageForm}</span>}
                  {item.packageDescription && <span className="ps-num">• {item.packageDescription}</span>}
                  {item.manufacturer && <span className="text-ink-muted">• {item.manufacturer}</span>}
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-ink-muted ps-num">
                  <span className="inline-flex items-center gap-1">
                    <Barcode className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    <span className="ps-stamp">{item.barcode || '—'}</span>
                  </span>

                  {isExisting && item.existingProduct ? (
                    <span className="font-medium text-success">
                      {t(locale, 'سعرك:', 'Saved:')} {item.existingProduct.defaultBoxSalePrice}{' '}
                      {t(locale, 'ج.م', 'EGP')}
                    </span>
                  ) : item.suggestedPublicPrice ? (
                    <span className="font-medium text-ink-primary">
                      {t(locale, 'استرشادي:', 'Ref:')} {item.suggestedPublicPrice}{' '}
                      {t(locale, 'ج.م', 'EGP')}
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}

          {!isLoading && hasSearchedCurrentQuery && results.length === 0 && (
            <div className="px-4 py-5 text-center space-y-1 bg-subtle/40">
              <div className="text-sm font-medium text-ink-primary">
                {t(
                  locale,
                  `لا توجد نتائج مطابقة لـ «${trimmedQuery}»`,
                  `No matches for "${trimmedQuery}"`
                )}
              </div>
              <p className="text-xs text-ink-muted">
                {t(
                  locale,
                  'يمكنك متابعة الإدخال يدوياً مع الاحتفاظ بما كتبته.',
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
              className="w-full px-3.5 py-2.5 bg-subtle hover:bg-[#e7e4dc] text-primary text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, 'متابعة الإدخال اليدوي أدناه', 'Continue manual entry below')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
