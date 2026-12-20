import type pg from 'pg';
import {
  LEGACY_ROLE_GRANTS,
  createPinVerifier,
  deduplicateChronologicalSaleReceipts,
  isLegacyRole,
  normalizeRole,
  sanitizePermissionOverrides,
  validatePinFormat,
  type AppUser,
  type AuditLogEntry,
  type SaleInvoice,
} from '@pharma/shared-domain';
import { hashPassword } from '../security/passwordHasher.js';

export async function runMigrations(pool: pg.Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pharmacies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      is_demo BOOLEAN NOT NULL DEFAULT FALSE,
      password_hash TEXT NOT NULL,
      sync_revision BIGINT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE pharmacies ADD COLUMN IF NOT EXISTS sync_revision BIGINT NOT NULL DEFAULT 1;
    ALTER TABLE pharmacies ADD COLUMN IF NOT EXISTS next_sale_seq INTEGER NOT NULL DEFAULT 1001;
    ALTER TABLE pharmacies ADD COLUMN IF NOT EXISTS owner_user_id TEXT;
    ALTER TABLE pharmacies ADD COLUMN IF NOT EXISTS rbac_migrated_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS app_users (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS role TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS username TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS pin_hash TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS pin_proof_key TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS password_hash TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invite_token_hash TEXT;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS failed_pin_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE app_users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_app_users_pharmacy ON app_users(pharmacy_id);
    CREATE INDEX IF NOT EXISTS idx_app_users_pharmacy_username
      ON app_users(pharmacy_id, lower(username));

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_suppliers_pharmacy ON suppliers(pharmacy_id);

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      barcode TEXT NOT NULL DEFAULT '',
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_products_pharmacy ON products(pharmacy_id);

    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_batches_pharmacy ON batches(pharmacy_id);

    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_purchases_pharmacy ON purchases(pharmacy_id);

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sales_pharmacy ON sales(pharmacy_id);
    CREATE INDEX IF NOT EXISTS idx_sales_pharmacy_receipt
      ON sales (pharmacy_id, (data->>'receiptNumber'));

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_adjustments_pharmacy ON stock_adjustments(pharmacy_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_audit_pharmacy ON audit_logs(pharmacy_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_pharmacy_created
      ON audit_logs(pharmacy_id, created_at DESC);

    -- Enforce append-only audit log integrity at the database level
    CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'Audit logs are immutable and cannot be updated';
      END IF;
      IF TG_OP = 'DELETE' THEN
        IF EXISTS (SELECT 1 FROM pharmacies WHERE id = OLD.pharmacy_id) THEN
          RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted';
        END IF;
        RETURN OLD;
      END IF;
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
    CREATE TRIGGER trg_audit_logs_immutable
      BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

    CREATE TABLE IF NOT EXISTS processed_sync_ops (
      operation_id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
      op_type TEXT NOT NULL,
      processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sync_ops_pharmacy ON processed_sync_ops(pharmacy_id);

    -- Authoritative Central Medicine Catalog (strictly separate from tenant pharmacy inventory & pricing)
    CREATE TABLE IF NOT EXISTS central_catalog_products (
      id TEXT PRIMARY KEY,
      arabic_name TEXT NOT NULL DEFAULT '',
      english_name TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL,
      active_ingredient TEXT NOT NULL DEFAULT '',
      active_ingredient_ar TEXT NOT NULL DEFAULT '',
      barcode TEXT NOT NULL DEFAULT '',
      barcode_valid BOOLEAN NOT NULL DEFAULT FALSE,
      strength TEXT NOT NULL DEFAULT '',
      dosage_form TEXT NOT NULL DEFAULT '',
      package_description TEXT NOT NULL DEFAULT '',
      strips_per_box INTEGER,
      pieces_per_strip INTEGER,
      package_reliable BOOLEAN NOT NULL DEFAULT FALSE,
      manufacturer TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      reference_price NUMERIC(12, 2),
      old_reference_price NUMERIC(12, 2),
      normalized_search_text TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'verified-seed',
      source_external_id TEXT,
      is_discontinued BOOLEAN NOT NULL DEFAULT FALSE,
      catalog_version BIGINT NOT NULL DEFAULT 1,
      source_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_central_catalog_barcode
      ON central_catalog_products(barcode)
      WHERE barcode <> '';
    CREATE INDEX IF NOT EXISTS idx_central_catalog_version
      ON central_catalog_products(catalog_version);
    CREATE INDEX IF NOT EXISTS idx_central_catalog_ext_id
      ON central_catalog_products(source, source_external_id);

    CREATE TABLE IF NOT EXISTS central_catalog_aliases (
      id BIGSERIAL PRIMARY KEY,
      catalog_product_id TEXT NOT NULL REFERENCES central_catalog_products(id) ON DELETE CASCADE,
      alias TEXT NOT NULL,
      normalized_alias TEXT NOT NULL,
      alias_type TEXT NOT NULL,
      is_verified BOOLEAN NOT NULL DEFAULT TRUE,
      source TEXT NOT NULL DEFAULT 'curated',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (catalog_product_id, normalized_alias, alias_type)
    );
    CREATE INDEX IF NOT EXISTS idx_central_aliases_product
      ON central_catalog_aliases(catalog_product_id);
    CREATE INDEX IF NOT EXISTS idx_central_aliases_norm
      ON central_catalog_aliases(normalized_alias);

    CREATE TABLE IF NOT EXISTS central_catalog_price_history (
      id BIGSERIAL PRIMARY KEY,
      catalog_product_id TEXT NOT NULL REFERENCES central_catalog_products(id) ON DELETE CASCADE,
      previous_price NUMERIC(12, 2),
      new_price NUMERIC(12, 2) NOT NULL,
      source TEXT NOT NULL,
      effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_central_price_hist_product
      ON central_catalog_price_history(catalog_product_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS central_catalog_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await runRolesAndPermissionsDataMigration(pool);
  await runSaleReceiptSequenceDataMigration(pool);
}

/**
 * Idempotent, safe legacy data migration:
 * - Maps PHARMACIST -> STAFF (+ grants preserving prior operational abilities)
 * - Maps ASSISTANT -> STAFF (limited defaults)
 * - Preserves OWNER accounts without promoting ordinary users
 * - Hashes legacy plaintext PINs into scrypt `pin_hash` + PBKDF2 offline `pinVerifier`
 * - Removes plaintext `pinCode` from non-demo JSONB records
 * - Sets `pharmacies.owner_user_id` only when unambiguous
 * - Records a SYSTEM `ROLES_MIGRATED` audit entry with before/after summary
 */
export async function runRolesAndPermissionsDataMigration(pool: pg.Pool): Promise<void> {
  const candidates = await pool.query(`
    SELECT DISTINCT p.id
    FROM pharmacies p
    LEFT JOIN app_users u ON u.pharmacy_id = p.id
    WHERE p.rbac_migrated_at IS NULL
       OR (
         u.id IS NOT NULL AND (
           u.role IS NULL
           OR (u.data->>'role') IN ('PHARMACIST', 'ASSISTANT')
           OR (NOT p.is_demo AND (u.data ? 'pinCode'))
           OR ((u.data ? 'pinCode') AND u.pin_hash IS NULL)
         )
       )
  `);

  for (const row of candidates.rows) {
    const pharmacyId = String(row.id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const phRes = await client.query(
        `SELECT id, is_demo, password_hash, owner_user_id, rbac_migrated_at
         FROM pharmacies WHERE id = $1 FOR UPDATE`,
        [pharmacyId]
      );
      if ((phRes.rowCount ?? 0) === 0) {
        await client.query('COMMIT');
        continue;
      }
      const ph = phRes.rows[0] as {
        id: string;
        is_demo: boolean;
        password_hash: string;
        owner_user_id: string | null;
        rbac_migrated_at: Date | null;
      };

      const usersRes = await client.query(
        `SELECT id, data, role, status, username, pin_hash, pin_proof_key, password_hash
         FROM app_users WHERE pharmacy_id = $1 FOR UPDATE`,
        [pharmacyId]
      );

      const beforeSummary: Array<{ id: string; role: string; active: boolean }> = [];
      const afterSummary: Array<{
        id: string;
        role: string;
        legacyRole?: string;
        status: string;
        grantedCount: number;
      }> = [];
      let changedAnyUser = false;
      const migratedOwnerIds: string[] = [];

      for (const uRow of usersRes.rows) {
        const rawData = (uRow.data ?? {}) as Record<string, any>;
        const rawRole = String(rawData.role ?? uRow.role ?? 'STAFF');
        const wasActive = rawData.active !== false;
        beforeSummary.push({ id: uRow.id, role: rawRole, active: wasActive });

        const nextStatus =
          rawData.status === 'ACTIVE' || rawData.status === 'SUSPENDED' || rawData.status === 'REMOVED'
            ? rawData.status
            : wasActive
              ? 'ACTIVE'
              : 'SUSPENDED';

        const legacy = isLegacyRole(rawRole) ? rawRole : rawData.legacyRole;
        const nextRole = normalizeRole(rawRole);

        let nextOverrides = rawData.permissionOverrides;
        if (nextRole === 'OWNER') {
          nextOverrides = undefined;
        } else if (isLegacyRole(rawRole)) {
          const existingGranted = Array.isArray(rawData.permissionOverrides?.granted)
            ? rawData.permissionOverrides.granted
            : [];
          const existingRevoked = Array.isArray(rawData.permissionOverrides?.revoked)
            ? rawData.permissionOverrides.revoked
            : [];
          nextOverrides = sanitizePermissionOverrides(nextRole, {
            granted: [...LEGACY_ROLE_GRANTS[rawRole], ...existingGranted],
            revoked: existingRevoked,
          });
        } else if (rawData.permissionOverrides) {
          nextOverrides = sanitizePermissionOverrides(nextRole, rawData.permissionOverrides);
        }

        const nextData: AppUser = {
          ...(rawData as AppUser),
          id: String(uRow.id),
          pharmacyId,
          role: nextRole,
          status: nextStatus,
          active: nextStatus === 'ACTIVE',
          username: String(rawData.username ?? uRow.username ?? 'user').trim().toLowerCase(),
          ...(legacy ? { legacyRole: legacy } : {}),
          ...(nextOverrides ? { permissionOverrides: nextOverrides } : {}),
        };
        if (nextRole === 'OWNER') {
          delete nextData.permissionOverrides;
        }

        let nextPinHash: string | null = uRow.pin_hash ?? null;
        let nextPinProofKey: string | null = uRow.pin_proof_key ?? null;
        let userChanged =
          uRow.role !== nextRole ||
          uRow.status !== nextStatus ||
          uRow.username !== nextData.username ||
          rawRole !== nextRole;

        const rawPin = typeof rawData.pinCode === 'string' ? rawData.pinCode.trim() : '';
        if (rawPin.length > 0 && (!nextPinHash || !nextData.pinVerifier)) {
          if (!nextPinHash) {
            nextPinHash = hashPassword(rawPin);
          }
          if (!nextData.pinVerifier || !nextPinProofKey) {
            const created = createPinVerifier(rawPin);
            nextData.pinVerifier = created.pinVerifier;
            nextPinProofKey = created.proofKey;
          }
          userChanged = true;
        }

        if (!ph.is_demo && 'pinCode' in nextData) {
          if (rawPin.length > 0 && !validatePinFormat(rawPin).valid) {
            nextData.pinSetupRequired = true;
          }
          delete nextData.pinCode;
          userChanged = true;
        }

        if (nextRole === 'OWNER' && nextStatus === 'ACTIVE') {
          migratedOwnerIds.push(String(uRow.id));
        }

        if (userChanged) {
          changedAnyUser = true;
        }

        await client.query(
          `UPDATE app_users
           SET data = $1,
               role = $2,
               status = $3,
               username = $4,
               pin_hash = $5,
               pin_proof_key = $6,
               updated_at = NOW()
           WHERE id = $7 AND pharmacy_id = $8`,
          [
            JSON.stringify(nextData),
            nextRole,
            nextStatus,
            nextData.username,
            nextPinHash,
            nextPinProofKey,
            uRow.id,
            pharmacyId,
          ]
        );

        afterSummary.push({
          id: String(uRow.id),
          role: nextRole,
          ...(legacy ? { legacyRole: legacy } : {}),
          status: nextStatus,
          grantedCount: nextData.permissionOverrides?.granted?.length ?? 0,
        });
      }

      // Resolve primary owner_user_id ONLY when unambiguous
      let ownerUserId = ph.owner_user_id;
      if (!ownerUserId && migratedOwnerIds.length > 0) {
        const deterministicOwner = migratedOwnerIds.find(
          (id) => id === `${pharmacyId}-owner` || id === `${pharmacyId}-user-owner`
        );
        if (deterministicOwner) {
          ownerUserId = deterministicOwner;
        } else if (migratedOwnerIds.length === 1) {
          ownerUserId = migratedOwnerIds[0];
        }
      }

      if (ownerUserId) {
        await client.query(
          `UPDATE app_users
           SET password_hash = COALESCE(password_hash, $1)
           WHERE id = $2 AND pharmacy_id = $3`,
          [ph.password_hash, ownerUserId, pharmacyId]
        );
      }

      if (changedAnyUser && !ph.rbac_migrated_at) {
        const nowIso = new Date().toISOString();
        const auditLog: AuditLogEntry = {
          id: `${pharmacyId}-aud-rbac-mig`,
          pharmacyId,
          action: 'ROLES_MIGRATED',
          entityType: 'Pharmacy',
          entityId: pharmacyId,
          summary: 'ترقية نظام الصلاحيات والأدوار (OWNER / ADMIN / STAFF) وتشفير رموز الدخول',
          userId: 'system',
          userName: 'System Migration',
          actorType: 'SYSTEM',
          result: 'SUCCESS',
          source: 'SERVER',
          before: { users: beforeSummary },
          after: { users: afterSummary, ownerUserId: ownerUserId ?? null },
          createdAt: nowIso,
          receivedAt: nowIso,
        };
        await client.query(
          `INSERT INTO audit_logs (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [auditLog.id, pharmacyId, JSON.stringify(auditLog), nowIso]
        );
      }

      await client.query(
        `UPDATE pharmacies
         SET owner_user_id = COALESCE(owner_user_id, $1),
             rbac_migrated_at = COALESCE(rbac_migrated_at, NOW())
         WHERE id = $2`,
        [ownerUserId, pharmacyId]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

/**
 * Idempotent sale receipt sequence backfill & deduplication migration:
 * - Reassigns any duplicate or empty `receiptNumber` chronologically within each pharmacy.
 * - Advances `pharmacies.next_sale_seq` past the highest existing sequence number.
 * - Never touches `audit_logs` (protected by append-only trigger `trg_audit_logs_immutable`).
 */
export async function runSaleReceiptSequenceDataMigration(pool: pg.Pool): Promise<void> {
  const candidates = await pool.query(`
    SELECT DISTINCT p.id
    FROM pharmacies p
    WHERE EXISTS (
      SELECT 1 FROM sales s
      WHERE s.pharmacy_id = p.id
        AND (COALESCE(TRIM(s.data->>'receiptNumber'), '') = '')
    )
    OR EXISTS (
      SELECT 1 FROM sales s
      WHERE s.pharmacy_id = p.id
      GROUP BY s.data->>'receiptNumber'
      HAVING COUNT(*) > 1
    )
    OR (
      p.next_sale_seq <= 1001
      AND EXISTS (SELECT 1 FROM sales s WHERE s.pharmacy_id = p.id)
    )
  `);

  for (const row of candidates.rows) {
    const pharmacyId = String(row.id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const phRes = await client.query(
        `SELECT id, next_sale_seq FROM pharmacies WHERE id = $1 FOR UPDATE`,
        [pharmacyId]
      );
      if ((phRes.rowCount ?? 0) === 0) {
        await client.query('COMMIT');
        continue;
      }
      const currentNextSeq = Number(phRes.rows[0].next_sale_seq ?? 1001);

      const salesRes = await client.query(
        `SELECT id, data, created_at
         FROM sales
         WHERE pharmacy_id = $1
         ORDER BY created_at ASC, id ASC
         FOR UPDATE`,
        [pharmacyId]
      );

      const salesList: SaleInvoice[] = salesRes.rows.map((sRow) => {
        const data = (sRow.data ?? {}) as SaleInvoice;
        const createdAt =
          data.createdAt && data.createdAt.trim()
            ? data.createdAt
            : new Date(sRow.created_at).toISOString();
        return {
          ...data,
          id: String(sRow.id),
          pharmacyId,
          createdAt,
        };
      });

      const deduped = deduplicateChronologicalSaleReceipts(salesList, currentNextSeq);
      const reassignedIds = Object.keys(deduped.reassigned);

      if (reassignedIds.length > 0) {
        for (const updatedSale of deduped.sales) {
          if (deduped.reassigned[updatedSale.id]) {
            await client.query(
              `UPDATE sales SET data = $1 WHERE id = $2 AND pharmacy_id = $3`,
              [JSON.stringify(updatedSale), updatedSale.id, pharmacyId]
            );
          }
        }
        await client.query(
          `UPDATE pharmacies
           SET next_sale_seq = GREATEST(next_sale_seq, $1),
               sync_revision = sync_revision + 1
           WHERE id = $2`,
          [deduped.nextSaleSeq, pharmacyId]
        );
      } else {
        await client.query(
          `UPDATE pharmacies
           SET next_sale_seq = GREATEST(next_sale_seq, $1)
           WHERE id = $2`,
          [deduped.nextSaleSeq, pharmacyId]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
