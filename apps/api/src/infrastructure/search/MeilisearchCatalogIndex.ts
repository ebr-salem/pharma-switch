import {
  expandQueryWithVerifiedAliases,
  extractPhoneticSignature,
  normalizeDrugSearchText,
  parseScannedBarcode,
  rankCatalogItems,
  type CentralCatalogItem,
} from '@pharma/shared-domain';

export interface MeilisearchIndexDocument extends CentralCatalogItem {
  normalizedNameAr: string;
  normalizedNameEn: string;
  normalizedAliases: string[];
  normalizedActive: string;
  phoneticBrand: string;
  skeletonBrand: string;
  phoneticActive: string;
  skeletonActive: string;
}

export interface MeilisearchHealthInfo {
  available: boolean;
  version?: string;
  indexedDocuments?: number;
  isIndexing?: boolean;
  error?: string;
}

const INDEX_UID = 'central_medicines';

export const MEILI_INDEX_SCHEMA_VERSION = 'v2-universal-phonetic';

export function toMeilisearchDocument(item: CentralCatalogItem): MeilisearchIndexDocument {
  const brandSig = extractPhoneticSignature(`${item.englishName} ${item.arabicName}`, {
    maxWords: 8,
    minSkeletonLen: 3,
  });
  const activeSig = extractPhoneticSignature(
    `${item.activeIngredient ?? ''} ${item.activeIngredientAr ?? ''}`,
    { minSkeletonLen: 4 }
  );

  return {
    id: item.id,
    arabicName: item.arabicName,
    englishName: item.englishName,
    displayName: item.displayName,
    activeIngredient: item.activeIngredient,
    activeIngredientAr: item.activeIngredientAr ?? '',
    barcode: item.barcode ?? '',
    barcodeValid: Boolean(item.barcodeValid),
    strength: item.strength ?? '',
    dosageForm: item.dosageForm ?? '',
    packageDescription: item.packageDescription ?? '',
    stripsPerBox: item.stripsPerBox,
    piecesPerStrip: item.piecesPerStrip,
    packageReliable: Boolean(item.packageReliable),
    manufacturer: item.manufacturer ?? '',
    category: item.category ?? '',
    referencePrice: item.referencePrice,
    verifiedAliases: item.verifiedAliases ?? [],
    source: item.source,
    catalogVersion: item.catalogVersion,
    isDiscontinued: Boolean(item.isDiscontinued),
    updatedAt: item.updatedAt,
    normalizedNameAr: normalizeDrugSearchText(item.arabicName),
    normalizedNameEn: normalizeDrugSearchText(item.englishName),
    normalizedAliases: Array.from(
      new Set((item.verifiedAliases ?? []).map((a) => normalizeDrugSearchText(a)).filter(Boolean))
    ),
    normalizedActive: normalizeDrugSearchText(
      `${item.activeIngredient ?? ''} ${item.activeIngredientAr ?? ''}`
    ),
    phoneticBrand: brandSig.phoneticTokens.join(' '),
    skeletonBrand: brandSig.skeletonTokens.join(' '),
    phoneticActive: activeSig.phoneticTokens.join(' '),
    skeletonActive: activeSig.skeletonTokens.join(' '),
  };
}

/**
 * Dedicated Meilisearch Search Index Adapter.
 * - Never exposes master key to browsers (server-to-server internal Docker network only).
 * - Never indexes private pharmacy inventory, costs, quantities, or expiry batches.
 * - Treats Meilisearch strictly as a secondary search index; failures are retried and logged without losing DB data.
 */
export class MeilisearchCatalogIndex {
  private readonly host: string;
  private readonly masterKey: string;
  private settingsConfigured = false;

  constructor(options?: { host?: string; masterKey?: string }) {
    this.host = (options?.host ?? process.env.MEILI_HOST ?? 'http://meilisearch:7700').replace(
      /\/+$/,
      ''
    );
    this.masterKey = options?.masterKey ?? process.env.MEILI_MASTER_KEY ?? '';
  }

  isConfigured(): boolean {
    return Boolean(this.host && this.masterKey);
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = 6000
  ): Promise<T> {
    const headers: Record<string, string> = {
      ...((init.headers as Record<string, string>) ?? {}),
    };
    if (this.masterKey) {
      headers.Authorization = `Bearer ${this.masterKey}`;
    }
    if (init.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${this.host}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        `Meilisearch HTTP ${res.status}: ${(body as { message?: string })?.message ?? res.statusText}`
      );
    }
    return body as T;
  }

  async waitForTask(taskUid: number, maxWaitMs = 30_000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const task = await this.request<{
        status: 'enqueued' | 'processing' | 'succeeded' | 'failed' | 'canceled';
        error?: { message?: string };
      }>(`/tasks/${taskUid}`, { method: 'GET' }, 5000);

      if (task.status === 'succeeded') return;
      if (task.status === 'failed' || task.status === 'canceled') {
        throw new Error(`Meilisearch task ${taskUid} ${task.status}: ${task.error?.message ?? ''}`);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async getHealthAndStats(): Promise<MeilisearchHealthInfo> {
    if (!this.isConfigured()) {
      return { available: false, error: 'MEILI_MASTER_KEY not configured' };
    }
    try {
      const [health, versionInfo, stats] = await Promise.all([
        this.request<{ status: string }>('/health', { method: 'GET' }, 2500),
        this.request<{ pkgVersion: string }>('/version', { method: 'GET' }, 2500),
        this.request<{ numberOfDocuments: number; isIndexing: boolean }>(
          `/indexes/${INDEX_UID}/stats`,
          { method: 'GET' },
          2500
        ).catch(() => ({ numberOfDocuments: 0, isIndexing: false })),
      ]);

      return {
        available: health.status === 'available',
        version: versionInfo.pkgVersion,
        indexedDocuments: stats.numberOfDocuments,
        isIndexing: stats.isIndexing,
      };
    } catch (err) {
      return {
        available: false,
        error: err instanceof Error ? err.message : 'Meilisearch unreachable',
      };
    }
  }

  async ensureIndexConfigured(): Promise<void> {
    if (!this.isConfigured() || this.settingsConfigured) return;

    // Create index if not exists (ignore index_already_exists)
    try {
      const createTask = await this.request<{ taskUid?: number }>('/indexes', {
        method: 'POST',
        body: JSON.stringify({ uid: INDEX_UID, primaryKey: 'id' }),
      });
      if (typeof createTask.taskUid === 'number') {
        await this.waitForTask(createTask.taskUid, 10_000).catch(() => undefined);
      }
    } catch {
      // Index may already exist
    }

    const settingsTask = await this.request<{ taskUid?: number }>(
      `/indexes/${INDEX_UID}/settings`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          searchableAttributes: [
            'barcode',
            'englishName',
            'arabicName',
            'normalizedNameEn',
            'normalizedNameAr',
            'verifiedAliases',
            'normalizedAliases',
            'phoneticBrand',
            'skeletonBrand',
            'activeIngredient',
            'activeIngredientAr',
            'normalizedActive',
            'phoneticActive',
            'skeletonActive',
            'manufacturer',
          ],
          displayedAttributes: [
            'id',
            'arabicName',
            'englishName',
            'displayName',
            'activeIngredient',
            'activeIngredientAr',
            'barcode',
            'barcodeValid',
            'strength',
            'dosageForm',
            'packageDescription',
            'stripsPerBox',
            'piecesPerStrip',
            'packageReliable',
            'manufacturer',
            'category',
            'referencePrice',
            'verifiedAliases',
            'source',
            'catalogVersion',
            'isDiscontinued',
            'updatedAt',
          ],
          filterableAttributes: ['barcode', 'isDiscontinued', 'dosageForm'],
          sortableAttributes: ['catalogVersion', 'updatedAt'],
          rankingRules: ['words', 'exactness', 'typo', 'proximity', 'attribute', 'sort'],
          typoTolerance: {
            enabled: true,
            minWordSizeForTypos: {
              oneTypo: 4,
              twoTypos: 6,
            },
            disableOnAttributes: ['barcode', 'skeletonBrand', 'skeletonActive'],
          },
        }),
      },
      10_000
    );

    if (typeof settingsTask.taskUid === 'number') {
      await this.waitForTask(settingsTask.taskUid, 15_000);
    }
    this.settingsConfigured = true;
  }

  /**
   * Indexes or updates a batch of CentralCatalogItem records with safe chunking & retry.
   */
  async upsertDocuments(items: CentralCatalogItem[], chunkSize = 2500): Promise<void> {
    if (!this.isConfigured() || items.length === 0) return;
    await this.ensureIndexConfigured();

    const taskUids: number[] = [];
    for (let offset = 0; offset < items.length; offset += chunkSize) {
      const slice = items.slice(offset, offset + chunkSize).map(toMeilisearchDocument);
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const res = await this.request<{ taskUid?: number }>(
            `/indexes/${INDEX_UID}/documents`,
            {
              method: 'POST',
              body: JSON.stringify(slice),
            },
            20_000
          );
          if (typeof res.taskUid === 'number') {
            taskUids.push(res.taskUid);
          }
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 300 * attempt));
        }
      }
      if (lastErr) {
        throw lastErr;
      }
    }

    // Wait for final batch task so index is immediately queryable
    if (taskUids.length > 0) {
      await this.waitForTask(taskUids[taskUids.length - 1], 60_000);
    }
  }

  async deleteDocuments(ids: string[]): Promise<void> {
    if (!this.isConfigured() || ids.length === 0) return;
    await this.ensureIndexConfigured();
    const res = await this.request<{ taskUid?: number }>(
      `/indexes/${INDEX_UID}/documents/delete-batch`,
      {
        method: 'POST',
        body: JSON.stringify(ids),
      },
      10_000
    );
    if (typeof res.taskUid === 'number') {
      await this.waitForTask(res.taskUid, 15_000);
    }
  }

  /**
   * Exact barcode search via strict filter (zero fuzzy matching).
   */
  async findByExactBarcode(rawBarcode: string, limit = 8): Promise<CentralCatalogItem[]> {
    const parsed = parseScannedBarcode(rawBarcode);
    if (!parsed.isBarcode || parsed.candidateBarcodes.length === 0) {
      return [];
    }
    await this.ensureIndexConfigured();

    const escaped = parsed.candidateBarcodes
      .filter((c) => /^[0-9A-Za-z\-]+$/.test(c))
      .map((c) => `"${c}"`);
    if (escaped.length === 0) return [];

    const res = await this.request<{ hits: CentralCatalogItem[] }>(
      `/indexes/${INDEX_UID}/search`,
      {
        method: 'POST',
        body: JSON.stringify({
          q: '',
          filter: `barcode IN [${escaped.join(', ')}] AND isDiscontinued = false`,
          limit: Math.max(12, limit * 2),
        }),
      },
      3000
    );

    const ranked = rankCatalogItems(rawBarcode, res.hits ?? [], limit * 2).map((r) => r.item);
    return this.deduplicateSeedVsOpenDataset(ranked).slice(0, limit);
  }

  private deduplicateSeedVsOpenDataset(items: CentralCatalogItem[]): CentralCatalogItem[] {
    const out: CentralCatalogItem[] = [];
    const seenSeedSignatures = new Set<string>();
    for (const item of items) {
      const sig = `${item.barcode || ''}:${normalizeDrugSearchText(item.englishName).split(' ').slice(0, 3).join(' ')}`;
      if (item.source === 'verified-seed') {
        seenSeedSignatures.add(sig);
        out.push(item);
      } else if (!seenSeedSignatures.has(sig)) {
        out.push(item);
      }
    }
    return out;
  }

  /**
   * Intelligent Arabic/English text & active-ingredient search via Meilisearch multi-search
   * combined with deterministic 7-tier domain ranking and numeric-strength safety validation.
   */
  async searchMedicines(rawQuery: string, limit = 8): Promise<CentralCatalogItem[]> {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];

    const parsed = parseScannedBarcode(trimmed);
    if (parsed.isBarcode) {
      return this.findByExactBarcode(trimmed, limit);
    }

    await this.ensureIndexConfigured();

    const norm = normalizeDrugSearchText(trimmed);
    const expanded = expandQueryWithVerifiedAliases(trimmed);
    const crossScript = expanded.find((e) => e !== norm && /[a-z]/.test(e) !== /[a-z]/.test(norm));

    // Universal phonetic & consonant-skeleton query expansion across all 27,600+ catalog items
    const qSig = extractPhoneticSignature(trimmed, { minSkeletonLen: 3 });
    const phonQuery = qSig.phoneticTokens.join(' ');
    const skelQuery = qSig.skeletonTokens.join(' ');

    const distinctQueries = Array.from(
      new Set(
        [
          norm || trimmed,
          ...(crossScript ? [crossScript] : []),
          ...(phonQuery && phonQuery !== norm ? [phonQuery] : []),
          ...(skelQuery && skelQuery !== phonQuery ? [skelQuery] : []),
        ].filter(Boolean)
      )
    ).slice(0, 4);

    const candidateLimit = Math.max(20, limit * 3);
    const res = await this.request<{ results: Array<{ hits: CentralCatalogItem[] }> }>(
      '/multi-search',
      {
        method: 'POST',
        body: JSON.stringify({
          queries: distinctQueries.map((q) => ({
            indexUid: INDEX_UID,
            q,
            filter: 'isDiscontinued = false',
            limit: candidateLimit,
          })),
        }),
      },
      3500
    );

    const byId = new Map<string, CentralCatalogItem>();
    for (const group of res.results ?? []) {
      for (const hit of group.hits ?? []) {
        if (!byId.has(hit.id)) {
          byId.set(hit.id, hit);
        }
      }
    }

    const candidates = Array.from(byId.values());
    const ranked = rankCatalogItems(trimmed, candidates, limit * 2).map((r) => r.item);
    return this.deduplicateSeedVsOpenDataset(ranked).slice(0, limit);
  }
}
