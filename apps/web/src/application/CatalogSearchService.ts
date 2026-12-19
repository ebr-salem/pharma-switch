import {
  LocalCatalogSearchIndex,
  buildBuiltInCentralCatalogItems,
  buildUnifiedMedicineSearchResults,
  parseScannedBarcode,
  type CentralCatalogItem,
  type ParsedBarcodeResult,
  type Product,
  type UnifiedMedicineSearchResult,
} from '@pharma/shared-domain';
import { localDb } from '../infrastructure/db/DexieDatabase';
import { ApiClient } from '../infrastructure/api/ApiClient';

export type SearchExecutionMode = 'ONLINE' | 'OFFLINE' | 'LOCAL_FALLBACK';

export interface HybridMedicineSearchResponse {
  results: UnifiedMedicineSearchResult[];
  mode: SearchExecutionMode;
  parsedBarcode: ParsedBarcodeResult;
  externalFailed: boolean;
}

const BUILTIN_CATALOG = buildBuiltInCentralCatalogItems();

const META_CATALOG_VERSION = 'localCatalogSyncVersion';
const META_CATALOG_CURSOR = 'localCatalogSyncCursor';

/**
 * Hybrid Online + Offline Medicine Search & Incremental Device Catalog Cache Service.
 *
 * - Online: Searches local pharmacy products + cached catalog + remote Meilisearch API concurrently,
 *   deduplicates by stable identifiers, and caches returned catalog items locally in IndexedDB.
 * - Offline (or when remote service fails): Searches local pharmacy products + IndexedDB catalogCache +
 *   built-in verified Egyptian catalog with full Arabic/English normalization, verified aliases, and exact barcode matching.
 */
export class CatalogSearchService {
  private static activeDeltaSync: Promise<void> | null = null;
  private static localIndex: LocalCatalogSearchIndex | null = null;
  private static memoryCacheLoadedAt = 0;

  private static async getLocalCandidatesForQuery(
    rawQuery: string,
    parsedBarcode: ParsedBarcodeResult
  ): Promise<CentralCatalogItem[]> {
    if (parsedBarcode.isBarcode && parsedBarcode.candidateBarcodes.length > 0) {
      const exactHits = await localDb.catalogCache
        .where('barcode')
        .anyOf(parsedBarcode.candidateBarcodes)
        .toArray();
      const builtinHits = BUILTIN_CATALOG.filter(
        (b) => b.barcode && parsedBarcode.candidateBarcodes.includes(b.barcode)
      );
      return this.dedupeCatalogItems([...builtinHits, ...exactHits]);
    }

    const now = Date.now();
    if (!this.localIndex || now - this.memoryCacheLoadedAt > 30_000) {
      const stored = await localDb.catalogCache.toArray();
      this.localIndex = new LocalCatalogSearchIndex([...BUILTIN_CATALOG, ...stored]);
      this.memoryCacheLoadedAt = now;
    }
    return this.localIndex.queryCandidates(rawQuery, 160);
  }

  private static dedupeCatalogItems(items: CentralCatalogItem[]): CentralCatalogItem[] {
    const map = new Map<string, CentralCatalogItem>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return Array.from(map.values());
  }

  static invalidateMemoryCache(): void {
    this.localIndex = null;
    this.memoryCacheLoadedAt = 0;
  }

  static async searchMedicines(params: {
    pharmacyId: string;
    query: string;
    pharmacyProducts?: Product[];
    limit?: number;
    signal?: AbortSignal;
  }): Promise<HybridMedicineSearchResponse> {
    const trimmed = (params.query ?? '').trim();
    const limit = params.limit ?? 7;
    const parsedBarcode = parseScannedBarcode(trimmed);

    if (!trimmed || (!parsedBarcode.isBarcode && trimmed.length < 2)) {
      return {
        results: [],
        mode: ApiClient.isEffectivelyOnline() ? 'ONLINE' : 'OFFLINE',
        parsedBarcode,
        externalFailed: false,
      };
    }

    const pharmacyProducts =
      params.pharmacyProducts ??
      (await localDb.products.where('pharmacyId').equals(params.pharmacyId).toArray());

    const localCatalog = await this.getLocalCandidatesForQuery(trimmed, parsedBarcode);

    if (!ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) {
      const results = buildUnifiedMedicineSearchResults({
        query: trimmed,
        pharmacyProducts,
        catalogCandidates: localCatalog,
        limit,
      });
      return {
        results,
        mode: 'OFFLINE',
        parsedBarcode,
        externalFailed: false,
      };
    }

    try {
      const remoteRes = parsedBarcode.isBarcode
        ? await ApiClient.lookupCentralBarcode(parsedBarcode.primaryBarcode, params.signal)
        : await ApiClient.searchCentralCatalog({
            query: trimmed,
            limit: Math.max(12, limit * 2),
            signal: params.signal,
          });

      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      if (remoteRes.items.length > 0) {
        // Persist discovered central catalog items locally for offline availability
        void localDb.catalogCache
          .bulkPut(remoteRes.items)
          .then(() => this.invalidateMemoryCache())
          .catch(() => undefined);
      }

      const mergedCatalog = this.dedupeCatalogItems([...remoteRes.items, ...localCatalog]);
      const results = buildUnifiedMedicineSearchResults({
        query: trimmed,
        pharmacyProducts,
        catalogCandidates: mergedCatalog,
        limit,
      });

      return {
        results,
        mode: 'ONLINE',
        parsedBarcode,
        externalFailed: false,
      };
    } catch (err) {
      if (
        params.signal?.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || err.message === 'Aborted'))
      ) {
        throw err;
      }

      // External / backend search failure must NEVER block the pharmacist — fall back to local search!
      const fallbackResults = buildUnifiedMedicineSearchResults({
        query: trimmed,
        pharmacyProducts,
        catalogCandidates: localCatalog,
        limit,
      });

      return {
        results: fallbackResults,
        mode: 'LOCAL_FALLBACK',
        parsedBarcode,
        externalFailed: true,
      };
    }
  }

  /**
   * Non-blocking incremental background synchronization of central catalog records & verified aliases
   * into IndexedDB so rural/village pharmacies have rich offline lookup without re-downloading unchanged data.
   */
  static async syncLocalCatalogCacheInBackground(maxPagesPerRun = 6): Promise<void> {
    if (!ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) return;
    if (this.activeDeltaSync) return this.activeDeltaSync;

    this.activeDeltaSync = (async () => {
      try {
        const storedVer = Number((await localDb.meta.get(META_CATALOG_VERSION))?.value ?? 0);
        let cursor = (await localDb.meta.get(META_CATALOG_CURSOR))?.value ?? '';

        for (let page = 0; page < maxPagesPerRun; page += 1) {
          if (!ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) break;

          const delta = await ApiClient.fetchCatalogDelta({
            sinceVersion: storedVer,
            afterId: cursor || undefined,
            limit: 600,
            prioritizeBarcoded: true,
          });

          if (delta.items.length > 0) {
            await localDb.catalogCache.bulkPut(delta.items);
            this.invalidateMemoryCache();
          }

          if (delta.hasMore && delta.nextCursor) {
            cursor = delta.nextCursor;
            await localDb.meta.put({ key: META_CATALOG_CURSOR, value: cursor });
          } else {
            await localDb.meta.put({
              key: META_CATALOG_VERSION,
              value: String(delta.currentVersion),
            });
            await localDb.meta.delete(META_CATALOG_CURSOR);
            break;
          }
        }
      } catch {
        // Silent background resilience: offline search continues working with existing cached items
      }
    })();

    try {
      await this.activeDeltaSync;
    } finally {
      this.activeDeltaSync = null;
    }
  }
}
