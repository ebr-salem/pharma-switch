import type { FastifyBaseLogger } from 'fastify';
import {
  isLikelyBarcodeQuery,
  type CentralCatalogItem,
} from '@pharma/shared-domain';
import type { PostgresCentralCatalogRepository } from '../../infrastructure/repositories/PostgresCentralCatalogRepository.js';
import {
  MEILI_INDEX_SCHEMA_VERSION,
  type MeilisearchCatalogIndex,
  type MeilisearchHealthInfo,
} from '../../infrastructure/search/MeilisearchCatalogIndex.js';

const DEFAULT_PROVIDER_UPDATE_URL =
  'https://raw.githubusercontent.com/mahmoudfalous/eg-drugs/main/data/eg_drugs.json';

export class CatalogUseCases {
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private isIndexing = false;
  private cachedCatalogVersion = 1;

  constructor(
    private readonly catalogRepo: PostgresCentralCatalogRepository,
    private readonly searchIndex: MeilisearchCatalogIndex,
    private readonly logger?: FastifyBaseLogger
  ) {}

  /**
   * Non-blocking startup initialization:
   * 1. Seeds PostgreSQL central catalog idempotently (authoritative source of truth).
   * 2. Synchronizes Meilisearch search index if needed, with retries if Meilisearch is still warming up.
   * 3. Never crashes or blocks pharmacy operations if Meilisearch is temporarily unavailable.
   */
  async initializeCatalogAndIndex(): Promise<void> {
    try {
      const seedRes = await this.catalogRepo.seedIfNeeded();
      this.cachedCatalogVersion = seedRes.catalogVersion;
      this.logger?.info(
        {
          seeded: seedRes.seeded,
          totalCount: seedRes.totalCount,
          catalogVersion: seedRes.catalogVersion,
        },
        'Central Egyptian medicine catalog verified in PostgreSQL.'
      );

      await this.ensureMeilisearchSynchronized(seedRes.catalogVersion);
    } catch (err) {
      this.logger?.error({ err }, 'Error during central catalog startup initialization.');
    }
  }

  /**
   * Synchronizes Meilisearch with PostgreSQL authoritative catalog if out of date or empty.
   */
  async ensureMeilisearchSynchronized(targetVersion?: number): Promise<void> {
    if (this.isIndexing || !this.searchIndex.isConfigured()) return;
    this.isIndexing = true;

    try {
      const dbVersion = targetVersion ?? (await this.catalogRepo.getCurrentCatalogVersion());
      const indexedVersion = Number(
        (await this.catalogRepo.getMeta('meilisearch_indexed_version')) ?? 0
      );
      const indexedSchema =
        (await this.catalogRepo.getMeta('meilisearch_schema_version')) ?? '';

      // Wait briefly for Meilisearch container readiness on cold boot
      let health: MeilisearchHealthInfo = { available: false };
      for (let attempt = 1; attempt <= 8; attempt += 1) {
        health = await this.searchIndex.getHealthAndStats();
        if (health.available) break;
        await new Promise((r) => setTimeout(r, 1000));
      }

      if (!health.available) {
        const msg = health.error ?? 'Meilisearch unavailable';
        await this.catalogRepo.setMeta('last_meilisearch_error', msg);
        this.logger?.warn(
          { error: msg },
          'Meilisearch unavailable during sync check; PostgreSQL fallback remains active.'
        );
        return;
      }

      const dbCount = await this.catalogRepo.getCatalogCount();
      if (
        indexedVersion === dbVersion &&
        indexedSchema === MEILI_INDEX_SCHEMA_VERSION &&
        (health.indexedDocuments ?? 0) >= dbCount &&
        dbCount > 0
      ) {
        await this.searchIndex.ensureIndexConfigured();
        return;
      }

      const startMs = Date.now();
      await this.searchIndex.ensureIndexConfigured();
      const allItems = await this.catalogRepo.loadAllActiveCatalogItems();
      await this.searchIndex.upsertDocuments(allItems);
      await this.catalogRepo.setMeta('meilisearch_indexed_version', String(dbVersion));
      await this.catalogRepo.setMeta('meilisearch_schema_version', MEILI_INDEX_SCHEMA_VERSION);
      await this.catalogRepo.setMeta('last_meilisearch_error', '');

      this.logger?.info(
        {
          indexedCount: allItems.length,
          catalogVersion: dbVersion,
          durationMs: Date.now() - startMs,
          meilisearchVersion: health.version,
        },
        'Meilisearch central_medicines index synchronized successfully.'
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown indexing error';
      await this.catalogRepo.setMeta('last_meilisearch_error', errMsg).catch(() => undefined);
      this.logger?.error({ err }, 'Failed to synchronize Meilisearch index; DB remains authoritative.');
    } finally {
      this.isIndexing = false;
    }
  }

  /**
   * Unified backend medicine lookup:
   * - Enforces exact-match-only for barcode lookups.
   * - Queries Meilisearch first (~1-4ms), falling back transparently to PostgreSQL if Meilisearch fails.
   */
  async searchCatalog(params: {
    query: string;
    limit?: number;
  }): Promise<{
    items: CentralCatalogItem[];
    engine: 'meilisearch' | 'postgres-fallback';
    isBarcodeQuery: boolean;
    catalogVersion: number;
  }> {
    const q = (params.query ?? '').trim();
    const limit = Math.min(20, Math.max(1, params.limit ?? 8));
    const isBarcode = isLikelyBarcodeQuery(q);
    const catalogVersion = this.cachedCatalogVersion;

    if (!q || (!isBarcode && q.length < 2)) {
      return {
        items: [],
        engine: 'meilisearch',
        isBarcodeQuery: isBarcode,
        catalogVersion,
      };
    }

    if (this.searchIndex.isConfigured()) {
      try {
        const items = isBarcode
          ? await this.searchIndex.findByExactBarcode(q, limit)
          : await this.searchIndex.searchMedicines(q, limit);
        return {
          items,
          engine: 'meilisearch',
          isBarcodeQuery: isBarcode,
          catalogVersion,
        };
      } catch (err) {
        this.logger?.warn(
          { err, query: q },
          'Meilisearch query failed; falling back transparently to authoritative PostgreSQL search.'
        );
      }
    }

    const fallbackItems = isBarcode
      ? await this.catalogRepo.findByExactBarcode(q, limit)
      : await this.catalogRepo.searchFallback(q, limit);

    return {
      items: fallbackItems,
      engine: 'postgres-fallback',
      isBarcodeQuery: isBarcode,
      catalogVersion,
    };
  }

  async lookupExactBarcode(barcode: string): Promise<{
    items: CentralCatalogItem[];
    engine: 'meilisearch' | 'postgres-fallback';
    catalogVersion: number;
  }> {
    const clean = (barcode ?? '').trim();
    const catalogVersion = this.cachedCatalogVersion;
    if (!clean) {
      return { items: [], engine: 'meilisearch', catalogVersion };
    }

    if (this.searchIndex.isConfigured()) {
      try {
        const items = await this.searchIndex.findByExactBarcode(clean, 8);
        return { items, engine: 'meilisearch', catalogVersion };
      } catch (err) {
        this.logger?.warn({ err, barcode: clean }, 'Meilisearch barcode lookup failed; using PostgreSQL.');
      }
    }

    const items = await this.catalogRepo.findByExactBarcode(clean, 8);
    return { items, engine: 'postgres-fallback', catalogVersion };
  }

  async getDeltaChanges(params: {
    sinceVersion: number;
    afterId?: string;
    limit?: number;
    prioritizeBarcoded?: boolean;
  }) {
    return this.catalogRepo.getCatalogChangesSince(params);
  }

  async getCatalogStatus() {
    const [catalogVersion, totalProducts, lastProviderSyncAt, meiliHealth] = await Promise.all([
      this.catalogRepo.getCurrentCatalogVersion(),
      this.catalogRepo.getCatalogCount(),
      this.catalogRepo.getMeta('last_provider_sync_at'),
      this.searchIndex.getHealthAndStats(),
    ]);

    return {
      catalogVersion,
      totalProducts,
      lastProviderSyncAt,
      attribution:
        'Egyptian Drug Database (eg-drugs) by Mahmoud Mohamed (CC BY 4.0) + PharmaSwitch Verified Aliases',
      searchEngine: meiliHealth,
    };
  }

  /**
   * Optional scheduled incremental synchronization against the CC BY 4.0 eg-drugs feed.
   * Uses HTTP ETag conditional requests so the catalog is NEVER downloaded unnecessarily when unchanged,
   * and only runs if explicitly configured via CATALOG_SYNC_INTERVAL_HOURS > 0.
   */
  startScheduledSyncIfConfigured(): void {
    const hours = Number(process.env.CATALOG_SYNC_INTERVAL_HOURS ?? 0);
    if (!Number.isFinite(hours) || hours <= 0) {
      this.logger?.info(
        'Scheduled external catalog polling is disabled (CATALOG_SYNC_INTERVAL_HOURS=0); local authoritative catalog is active.'
      );
      return;
    }

    const intervalMs = Math.max(1, hours) * 60 * 60 * 1000;
    const providerUrl = process.env.CATALOG_PROVIDER_URL || DEFAULT_PROVIDER_UPDATE_URL;

    this.logger?.info(
      { intervalHours: hours, providerUrl },
      'Scheduled incremental catalog update worker enabled.'
    );

    this.syncTimer = setInterval(() => {
      void this.runSingleIncrementalProviderSync(providerUrl);
    }, intervalMs);

    if (this.syncTimer.unref) {
      this.syncTimer.unref();
    }
  }

  async runSingleIncrementalProviderSync(providerUrl = DEFAULT_PROVIDER_UPDATE_URL): Promise<void> {
    try {
      const prevEtag = await this.catalogRepo.getMeta('last_provider_etag');
      const headers: Record<string, string> = {};
      if (prevEtag) {
        headers['If-None-Match'] = prevEtag;
      }

      const res = await fetch(providerUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(30_000),
      });

      if (res.status === 304) {
        await this.catalogRepo.setMeta('last_provider_sync_at', new Date().toISOString());
        this.logger?.info('Central catalog provider returned 304 Not Modified; skipping download.');
        return;
      }

      if (!res.ok) {
        throw new Error(`Provider returned HTTP ${res.status}`);
      }

      const rawData = (await res.json()) as unknown[];
      if (!Array.isArray(rawData)) {
        throw new Error('Provider payload is not a valid JSON array.');
      }

      const updateRes = await this.catalogRepo.applyIncrementalDatasetUpdate(
        rawData,
        'eg-drugs-cc-by-4.0'
      );
      this.cachedCatalogVersion = updateRes.catalogVersion;

      const newEtag = res.headers.get('etag');
      if (newEtag) {
        await this.catalogRepo.setMeta('last_provider_etag', newEtag);
      }

      if (updateRes.changedItems.length > 0 && this.searchIndex.isConfigured()) {
        try {
          await this.searchIndex.upsertDocuments(updateRes.changedItems);
          await this.catalogRepo.setMeta(
            'meilisearch_indexed_version',
            String(updateRes.catalogVersion)
          );
        } catch (indexErr) {
          this.logger?.error(
            { err: indexErr },
            'Incremental Meilisearch update failed; will reconcile on next check.'
          );
        }
      }

      this.logger?.info(
        {
          catalogVersion: updateRes.catalogVersion,
          inserted: updateRes.insertedCount,
          updated: updateRes.updatedCount,
          priceChangesRecorded: updateRes.priceChangesRecorded,
        },
        'Incremental central catalog synchronization completed.'
      );
    } catch (err) {
      this.logger?.warn({ err }, 'Scheduled catalog sync attempt failed safely; existing catalog intact.');
    }
  }
}
