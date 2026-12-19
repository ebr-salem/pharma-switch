import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type pg from 'pg';
import { z } from 'zod';
import {
  buildBuiltInCentralCatalogItems,
  deriveVerifiedAliasesForCatalogRecord,
  expandQueryWithVerifiedAliases,
  extractPhoneticSignature,
  extractStructuredPackageAndForm,
  normalizeDrugSearchText,
  parseScannedBarcode,
  rankCatalogItems,
  type CatalogVerifiedAlias,
  type CentralCatalogItem,
} from '@pharma/shared-domain';

export const RawEgDrugRecordSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: z.string().default(''),
  arabic: z.string().default(''),
  active: z.string().default(''),
  company: z.string().default(''),
  price: z.union([z.string(), z.number()]).optional().default(''),
  oldprice: z.union([z.string(), z.number()]).optional().default(''),
  barcode: z.string().optional().default(''),
  barcode_valid: z.union([z.string(), z.number(), z.boolean()]).optional().default('0'),
  units: z.union([z.string(), z.number()]).optional().default(''),
  description: z.string().optional().default(''),
});

export type RawEgDrugRecord = z.infer<typeof RawEgDrugRecordSchema>;

interface PreparedCatalogRow {
  item: CentralCatalogItem;
  aliases: CatalogVerifiedAlias[];
  sourceExternalId: string | null;
}

function parseOptionalPrice(val: string | number | undefined): number | null {
  if (val === undefined || val === null) return null;
  const num = Number(String(val).trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

export function transformEgDrugToCatalogRow(
  raw: RawEgDrugRecord,
  catalogVersion: number,
  nowIso: string
): PreparedCatalogRow | null {
  const englishName = (raw.name ?? '').trim();
  const arabicName = (raw.arabic ?? '').trim();
  if (!englishName && !arabicName) return null;

  const id = `egd-${String(raw.id).trim().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const activeIngredient = (raw.active ?? '').trim();
  const cleanBarcode = (raw.barcode ?? '').trim();
  const barcodeValid =
    raw.barcode_valid === true ||
    String(raw.barcode_valid).trim() === '1' ||
    /^\d{8,14}$/.test(cleanBarcode);

  const pkg = extractStructuredPackageAndForm({
    englishName,
    arabicName,
    rawUnits: raw.units,
  });

  const derived = deriveVerifiedAliasesForCatalogRecord({
    englishName,
    arabicName,
    activeIngredient,
  });

  const displayName =
    arabicName && englishName && arabicName !== englishName
      ? `${arabicName} - ${englishName}`
      : arabicName || englishName;

  const referencePrice = parseOptionalPrice(raw.price);
  const oldReferencePrice = parseOptionalPrice(raw.oldprice);

  return {
    sourceExternalId: String(raw.id),
    aliases: derived.aliases,
    item: {
      id,
      arabicName: arabicName || englishName,
      englishName: englishName || arabicName,
      displayName,
      activeIngredient,
      activeIngredientAr: derived.activeIngredientAr,
      barcode: cleanBarcode,
      barcodeValid,
      strength: pkg.strength,
      dosageForm: pkg.dosageForm,
      packageDescription: pkg.packageDescription,
      stripsPerBox: pkg.stripsPerBox,
      piecesPerStrip: pkg.piecesPerStrip,
      packageReliable: pkg.packageReliable,
      manufacturer: (raw.company ?? '').trim(),
      category: (raw.description ?? '').trim() || 'أدوية عامة',
      referencePrice,
      oldReferencePrice,
      verifiedAliases: derived.aliases.map((a) => a.alias),
      normalizedSearchText: derived.normalizedSearchText,
      source: 'eg-drugs-cc-by-4.0',
      catalogVersion,
      isDiscontinued: false,
      updatedAt: nowIso,
    },
  };
}

function mapDbRowToCatalogItem(row: Record<string, any>): CentralCatalogItem {
  return {
    id: row.id,
    arabicName: row.arabic_name,
    englishName: row.english_name,
    displayName: row.display_name,
    activeIngredient: row.active_ingredient,
    activeIngredientAr: row.active_ingredient_ar,
    barcode: row.barcode,
    barcodeValid: Boolean(row.barcode_valid),
    strength: row.strength,
    dosageForm: row.dosage_form,
    packageDescription: row.package_description,
    stripsPerBox: row.strips_per_box !== null ? Number(row.strips_per_box) : null,
    piecesPerStrip: row.pieces_per_strip !== null ? Number(row.pieces_per_strip) : null,
    packageReliable: Boolean(row.package_reliable),
    manufacturer: row.manufacturer,
    category: row.category,
    referencePrice: row.reference_price !== null ? Number(row.reference_price) : null,
    oldReferencePrice: row.old_reference_price !== null ? Number(row.old_reference_price) : null,
    verifiedAliases: Array.isArray(row.verified_aliases) ? row.verified_aliases : [],
    normalizedSearchText: row.normalized_search_text,
    source: row.source,
    catalogVersion: Number(row.catalog_version ?? 1),
    isDiscontinued: Boolean(row.is_discontinued),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * Authoritative PostgreSQL Repository for the Central Egyptian Medicine Catalog.
 * Keeps central reference data 100% isolated from private tenant pharmacy inventory & pricing.
 */
export class PostgresCentralCatalogRepository {
  constructor(private readonly pool: pg.Pool) {}

  async getMeta(key: string): Promise<string | null> {
    const res = await this.pool.query(
      `SELECT value FROM central_catalog_meta WHERE key = $1`,
      [key]
    );
    return (res.rowCount ?? 0) > 0 ? String(res.rows[0].value) : null;
  }

  async setMeta(key: string, value: string, client?: pg.PoolClient): Promise<void> {
    const runner = client ?? this.pool;
    await runner.query(
      `INSERT INTO central_catalog_meta (key, value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    );
  }

  async getCurrentCatalogVersion(): Promise<number> {
    const val = await this.getMeta('current_catalog_version');
    if (val) return Number(val);
    const res = await this.pool.query(
      `SELECT COALESCE(MAX(catalog_version), 0) AS max_ver FROM central_catalog_products`
    );
    return Number(res.rows[0]?.max_ver ?? 0);
  }

  async getCatalogCount(): Promise<number> {
    const res = await this.pool.query(
      `SELECT COUNT(*)::int AS cnt FROM central_catalog_products WHERE is_discontinued = FALSE`
    );
    return Number(res.rows[0]?.cnt ?? 0);
  }

  /**
   * Resolves the bundled compressed eg_drugs_catalog.json.gz path across dev/prod working directories.
   */
  resolveBundledDatasetPath(): string | null {
    const candidates = [
      resolve(process.cwd(), 'apps/api/data/eg_drugs_catalog.json.gz'),
      resolve(process.cwd(), 'data/eg_drugs_catalog.json.gz'),
    ];
    for (const p of candidates) {
      if (existsSync(p)) return p;
    }
    return null;
  }

  /**
   * Seeds the authoritative PostgreSQL central catalog idempotently from built-in verified templates
   * plus the bundled 27,617-record CC BY 4.0 Egyptian drug dataset.
   * Returns the list of changed/inserted items if a seed or update occurred.
   */
  async seedIfNeeded(): Promise<{
    seeded: boolean;
    totalCount: number;
    catalogVersion: number;
    changedItems: CentralCatalogItem[];
  }> {
    const datasetPath = this.resolveBundledDatasetPath();
    let gzBuffer: Buffer | null = null;
    let checksum = 'builtin-only-v2-phonetic';

    if (datasetPath) {
      gzBuffer = readFileSync(datasetPath);
      checksum = `eg-drugs-gz-v2-phonetic-${createHash('sha256').update(gzBuffer).digest('hex').slice(0, 16)}`;
    }

    const existingChecksum = await this.getMeta('seed_dataset_checksum');
    const existingCount = await this.getCatalogCount();
    const currentVer = await this.getCurrentCatalogVersion();

    if (existingChecksum === checksum && existingCount > 0) {
      return {
        seeded: false,
        totalCount: existingCount,
        catalogVersion: currentVer || 1,
        changedItems: [],
      };
    }

    const nextVersion = currentVer + 1;
    const nowIso = new Date().toISOString();
    const preparedRows: PreparedCatalogRow[] = [];
    const seenBarcodes = new Set<string>();

    // 1. Built-in verified seed templates take priority for their exact barcodes
    for (const seedItem of buildBuiltInCentralCatalogItems(nowIso)) {
      const derived = deriveVerifiedAliasesForCatalogRecord({
        englishName: seedItem.englishName,
        arabicName: seedItem.arabicName,
        activeIngredient: seedItem.activeIngredient,
      });
      if (seedItem.barcode) seenBarcodes.add(seedItem.barcode);
      preparedRows.push({
        item: { ...seedItem, catalogVersion: nextVersion, updatedAt: nowIso },
        aliases: derived.aliases,
        sourceExternalId: seedItem.id,
      });
    }

    // 2. Load 27,617 real Egyptian medicines from bundled eg_drugs_catalog.json.gz
    if (gzBuffer) {
      const rawJson = JSON.parse(gunzipSync(gzBuffer).toString('utf8')) as unknown[];
      for (const entry of rawJson) {
        const parsed = RawEgDrugRecordSchema.safeParse(entry);
        if (!parsed.success) continue;
        const row = transformEgDrugToCatalogRow(parsed.data, nextVersion, nowIso);
        if (!row) continue;
        // Avoid duplicate barcode collision with verified seed template of exact same barcode
        if (row.item.barcode && seenBarcodes.has(row.item.barcode) && row.item.id.startsWith('egd-')) {
          // Keep distinct product packages even if open dataset shares a barcode, unless identical display name
        }
        preparedRows.push(row);
      }
    }

    const changedItems = await this.applyCatalogBatchUpsert(preparedRows, nextVersion, checksum);
    const totalCount = await this.getCatalogCount();

    return {
      seeded: true,
      totalCount,
      catalogVersion: nextVersion,
      changedItems,
    };
  }

  /**
   * Incremental catalog synchronization for scheduled or administrative dataset updates:
   * - Validates incoming records before applying changes.
   * - Detects actual changes (names, barcode, packaging, manufacturer, reference price).
   * - Records reference price changes in central_catalog_price_history without touching pharmacy prices!
   * - Assigns a new catalog_version ONLY to changed/new records so device sync stays incremental.
   */
  async applyIncrementalDatasetUpdate(
    rawRecords: unknown[],
    sourceTag = 'eg-drugs-cc-by-4.0'
  ): Promise<{
    catalogVersion: number;
    insertedCount: number;
    updatedCount: number;
    priceChangesRecorded: number;
    changedItems: CentralCatalogItem[];
  }> {
    const currentVer = await this.getCurrentCatalogVersion();
    const candidateVersion = currentVer + 1;
    const nowIso = new Date().toISOString();

    const incoming: PreparedCatalogRow[] = [];
    for (const raw of rawRecords) {
      const parsed = RawEgDrugRecordSchema.safeParse(raw);
      if (!parsed.success) continue;
      const row = transformEgDrugToCatalogRow(parsed.data, candidateVersion, nowIso);
      if (row) {
        row.item.source = sourceTag;
        incoming.push(row);
      }
    }

    if (incoming.length === 0) {
      return {
        catalogVersion: currentVer,
        insertedCount: 0,
        updatedCount: 0,
        priceChangesRecorded: 0,
        changedItems: [],
      };
    }

    // Load existing snapshot summary for fast diffing
    const existingRes = await this.pool.query<{
      id: string;
      arabic_name: string;
      english_name: string;
      active_ingredient: string;
      barcode: string;
      manufacturer: string;
      reference_price: string | null;
      is_discontinued: boolean;
    }>(
      `SELECT id, arabic_name, english_name, active_ingredient, barcode, manufacturer, reference_price, is_discontinued
       FROM central_catalog_products`
    );

    const existingMap = new Map(existingRes.rows.map((r) => [r.id, r]));
    const changedRows: PreparedCatalogRow[] = [];
    const priceChanges: Array<{
      productId: string;
      previousPrice: number | null;
      newPrice: number;
      source: string;
    }> = [];

    let insertedCount = 0;
    let updatedCount = 0;

    for (const row of incoming) {
      const prev = existingMap.get(row.item.id);
      if (!prev) {
        insertedCount += 1;
        changedRows.push(row);
        continue;
      }

      const prevPrice = prev.reference_price !== null ? Number(prev.reference_price) : null;
      const nextPrice = row.item.referencePrice;
      const priceDiffers =
        nextPrice !== null && (prevPrice === null || Math.abs(prevPrice - nextPrice) >= 0.01);

      const metadataDiffers =
        prev.arabic_name !== row.item.arabicName ||
        prev.english_name !== row.item.englishName ||
        prev.active_ingredient !== row.item.activeIngredient ||
        prev.barcode !== row.item.barcode ||
        prev.manufacturer !== row.item.manufacturer ||
        prev.is_discontinued !== Boolean(row.item.isDiscontinued);

      if (priceDiffers || metadataDiffers) {
        updatedCount += 1;
        if (priceDiffers && nextPrice !== null) {
          row.item.oldReferencePrice = prevPrice;
          priceChanges.push({
            productId: row.item.id,
            previousPrice: prevPrice,
            newPrice: nextPrice,
            source: sourceTag,
          });
        }
        changedRows.push(row);
      }
    }

    if (changedRows.length === 0) {
      await this.setMeta('last_provider_sync_at', nowIso);
      return {
        catalogVersion: currentVer,
        insertedCount: 0,
        updatedCount: 0,
        priceChangesRecorded: 0,
        changedItems: [],
      };
    }

    const changedItems = await this.applyCatalogBatchUpsert(
      changedRows,
      candidateVersion,
      undefined,
      priceChanges
    );
    await this.setMeta('last_provider_sync_at', nowIso);

    return {
      catalogVersion: candidateVersion,
      insertedCount,
      updatedCount,
      priceChangesRecorded: priceChanges.length,
      changedItems,
    };
  }

  private async applyCatalogBatchUpsert(
    rows: PreparedCatalogRow[],
    catalogVersion: number,
    seedChecksum?: string,
    priceChanges: Array<{
      productId: string;
      previousPrice: number | null;
      newPrice: number;
      source: string;
    }> = []
  ): Promise<CentralCatalogItem[]> {
    const client = await this.pool.connect();
    const BATCH_SIZE = 450;

    try {
      await client.query('BEGIN');

      for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
        const chunk = rows.slice(offset, offset + BATCH_SIZE);
        const values: unknown[] = [];
        const placeholders: string[] = [];

        chunk.forEach((r, idx) => {
          const base = idx * 21;
          placeholders.push(
            `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15}, $${base + 16}, $${base + 17}, $${base + 18}, $${base + 19}, $${base + 20}, $${base + 21})`
          );
          values.push(
            r.item.id,
            r.item.arabicName,
            r.item.englishName,
            r.item.displayName,
            r.item.activeIngredient,
            r.item.activeIngredientAr ?? '',
            r.item.barcode ?? '',
            Boolean(r.item.barcodeValid),
            r.item.strength ?? '',
            r.item.dosageForm ?? '',
            r.item.packageDescription ?? '',
            r.item.stripsPerBox,
            r.item.piecesPerStrip,
            Boolean(r.item.packageReliable),
            r.item.manufacturer ?? '',
            r.item.category ?? '',
            r.item.referencePrice,
            r.item.oldReferencePrice ?? null,
            r.item.normalizedSearchText ?? '',
            r.item.source,
            catalogVersion
          );
        });

        await client.query(
          `INSERT INTO central_catalog_products (
            id, arabic_name, english_name, display_name, active_ingredient, active_ingredient_ar,
            barcode, barcode_valid, strength, dosage_form, package_description,
            strips_per_box, pieces_per_strip, package_reliable, manufacturer, category,
            reference_price, old_reference_price, normalized_search_text, source, catalog_version
          ) VALUES ${placeholders.join(', ')}
          ON CONFLICT (id) DO UPDATE SET
            arabic_name = EXCLUDED.arabic_name,
            english_name = EXCLUDED.english_name,
            display_name = EXCLUDED.display_name,
            active_ingredient = EXCLUDED.active_ingredient,
            active_ingredient_ar = EXCLUDED.active_ingredient_ar,
            barcode = EXCLUDED.barcode,
            barcode_valid = EXCLUDED.barcode_valid,
            strength = EXCLUDED.strength,
            dosage_form = EXCLUDED.dosage_form,
            package_description = EXCLUDED.package_description,
            strips_per_box = EXCLUDED.strips_per_box,
            pieces_per_strip = EXCLUDED.pieces_per_strip,
            package_reliable = EXCLUDED.package_reliable,
            manufacturer = EXCLUDED.manufacturer,
            category = EXCLUDED.category,
            reference_price = EXCLUDED.reference_price,
            old_reference_price = COALESCE(EXCLUDED.old_reference_price, central_catalog_products.old_reference_price),
            normalized_search_text = EXCLUDED.normalized_search_text,
            source = EXCLUDED.source,
            catalog_version = EXCLUDED.catalog_version,
            updated_at = NOW()`,
          values
        );

        // Batch upsert verified aliases for this chunk
        const aliasRows: Array<{
          productId: string;
          alias: string;
          norm: string;
          type: string;
          source: string;
        }> = [];
        for (const r of chunk) {
          for (const a of r.aliases) {
            aliasRows.push({
              productId: r.item.id,
              alias: a.alias,
              norm: a.normalizedAlias,
              type: a.aliasType,
              source: r.item.source,
            });
          }
        }

        const ALIAS_BATCH = 800;
        for (let aOff = 0; aOff < aliasRows.length; aOff += ALIAS_BATCH) {
          const aChunk = aliasRows.slice(aOff, aOff + ALIAS_BATCH);
          const aVals: unknown[] = [];
          const aPl: string[] = [];
          aChunk.forEach((ar, idx) => {
            const b = idx * 5;
            aPl.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`);
            aVals.push(ar.productId, ar.alias, ar.norm, ar.type, ar.source);
          });
          await client.query(
            `INSERT INTO central_catalog_aliases (
              catalog_product_id, alias, normalized_alias, alias_type, source
            ) VALUES ${aPl.join(', ')}
            ON CONFLICT (catalog_product_id, normalized_alias, alias_type) DO NOTHING`,
            aVals
          );
        }
      }

      // Record reference price changes separately from pharmacy-specific prices
      for (const pc of priceChanges) {
        await client.query(
          `INSERT INTO central_catalog_price_history (catalog_product_id, previous_price, new_price, source)
           VALUES ($1, $2, $3, $4)`,
          [pc.productId, pc.previousPrice, pc.newPrice, pc.source]
        );
      }

      await this.setMeta('current_catalog_version', String(catalogVersion), client);
      if (seedChecksum) {
        await this.setMeta('seed_dataset_checksum', seedChecksum, client);
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return rows.map((r) => r.item);
  }

  /**
   * Loads all active catalog items with their verified aliases (used for initial Meilisearch index sync).
   */
  async loadAllActiveCatalogItems(): Promise<CentralCatalogItem[]> {
    const res = await this.pool.query(
      `SELECT p.*,
              COALESCE(
                (SELECT json_agg(a.alias) FROM central_catalog_aliases a WHERE a.catalog_product_id = p.id),
                '[]'::json
              ) AS verified_aliases
       FROM central_catalog_products p
       WHERE p.is_discontinued = FALSE
       ORDER BY p.id ASC`
    );
    return res.rows.map(mapDbRowToCatalogItem);
  }

  /**
   * Exact barcode lookup against authoritative PostgreSQL index (zero fuzzy matching).
   */
  async findByExactBarcode(rawBarcode: string, limit = 8): Promise<CentralCatalogItem[]> {
    const parsed = parseScannedBarcode(rawBarcode);
    if (!parsed.isBarcode || parsed.candidateBarcodes.length === 0) {
      return [];
    }

    const res = await this.pool.query(
      `SELECT p.*,
              COALESCE(
                (SELECT json_agg(a.alias) FROM central_catalog_aliases a WHERE a.catalog_product_id = p.id),
                '[]'::json
              ) AS verified_aliases
       FROM central_catalog_products p
       WHERE p.is_discontinued = FALSE
         AND p.barcode = ANY($1::text[])
       LIMIT $2`,
      [parsed.candidateBarcodes, limit]
    );

    return res.rows.map(mapDbRowToCatalogItem);
  }

  /**
   * Resilient PostgreSQL fallback search when Meilisearch is temporarily unavailable or indexing.
   * Uses normalized_search_text & central_catalog_aliases + shared-domain 7-tier ranking.
   */
  async searchFallback(rawQuery: string, limit = 8): Promise<CentralCatalogItem[]> {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];

    const parsed = parseScannedBarcode(trimmed);
    if (parsed.isBarcode) {
      return this.findByExactBarcode(trimmed, limit);
    }

    const expanded = expandQueryWithVerifiedAliases(trimmed);
    const qSig = extractPhoneticSignature(trimmed, { minSkeletonLen: 3 });
    const patterns = Array.from(
      new Set(
        [
          ...expanded.flatMap((eq) => [eq, eq.split(' ')[0]]),
          ...qSig.phoneticTokens,
          ...qSig.skeletonTokens,
        ]
          .map((t) => normalizeDrugSearchText(t))
          .filter((t) => t.length >= 2)
      )
    )
      .slice(0, 8)
      .map((t) => `%${t}%`);

    if (patterns.length === 0) return [];

    const res = await this.pool.query(
      `SELECT p.*,
              COALESCE(
                (SELECT json_agg(a.alias) FROM central_catalog_aliases a WHERE a.catalog_product_id = p.id),
                '[]'::json
              ) AS verified_aliases
       FROM central_catalog_products p
       WHERE p.is_discontinued = FALSE
         AND p.normalized_search_text LIKE ANY($1::text[])
       LIMIT 120`,
      [patterns]
    );

    const candidates = res.rows.map(mapDbRowToCatalogItem);
    const ranked = rankCatalogItems(trimmed, candidates, limit);
    return ranked.map((r) => r.item);
  }

  /**
   * Incremental version-based delta feed for local offline device cache synchronization.
   * Avoids downloading the full catalog after small updates.
   */
  async getCatalogChangesSince(params: {
    sinceVersion: number;
    afterId?: string;
    limit?: number;
    prioritizeBarcoded?: boolean;
  }): Promise<{
    currentVersion: number;
    items: CentralCatalogItem[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const currentVersion = await this.getCurrentCatalogVersion();
    const limit = Math.min(1000, Math.max(1, params.limit ?? 500));
    const afterId = params.afterId ?? '';

    if (params.sinceVersion >= currentVersion) {
      return {
        currentVersion,
        items: [],
        hasMore: false,
        nextCursor: null,
      };
    }

    // For initial bootstrap (sinceVersion === 0) if prioritizeBarcoded is set, serve verified seed + barcoded records
    const barcodeClause =
      params.sinceVersion === 0 && params.prioritizeBarcoded
        ? `AND (p.source = 'verified-seed' OR p.barcode_valid = TRUE)`
        : '';

    const res = await this.pool.query(
      `SELECT p.*,
              COALESCE(
                (SELECT json_agg(a.alias) FROM central_catalog_aliases a WHERE a.catalog_product_id = p.id),
                '[]'::json
              ) AS verified_aliases
       FROM central_catalog_products p
       WHERE p.catalog_version > $1
         AND p.id > $2
         ${barcodeClause}
       ORDER BY p.id ASC
       LIMIT $3`,
      [params.sinceVersion, afterId, limit + 1]
    );

    const hasMore = res.rows.length > limit;
    const slice = hasMore ? res.rows.slice(0, limit) : res.rows;
    const items = slice.map(mapDbRowToCatalogItem);

    return {
      currentVersion,
      items,
      hasMore,
      nextCursor: hasMore && items.length > 0 ? items[items.length - 1].id : null,
    };
  }
}
