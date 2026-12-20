import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  computeNextSaleReceiptSeq,
  deduplicateChronologicalSaleReceipts,
  formatSaleReceiptNumber,
  getBaseUnitsPerBox,
  getMemberStatus,
  getRequiredPermissionsForSyncOp,
  hasAnyPermission,
  isMemberActive,
  normalizeRole,
  parseSaleReceiptSeq,
  roundMoney,
  validateEgyptianMobile,
  verifySyncOperationActorProof,
  type AppUser,
  type AuditLogEntry,
  type Batch,
  type PharmacyProfile,
  type Product,
  type PurchaseInvoice,
  type SaleInvoice,
  type StockAdjustment,
  type Supplier,
  type SyncOperation,
} from '@pharma/shared-domain';
import type {
  AuditLogCategory,
  AuditLogPageResult,
  IPharmacyRepository,
  PharmacySnapshot,
  StoredUserAuthRecord,
  SyncAuthContext,
  SyncBatchResult,
  UserCredentialSeed,
} from '../../domain/repositories/IPharmacyRepository.js';
import { sanitizeUserForClient } from '../../application/services/SnapshotScoper.js';

export class PostgresPharmacyRepository implements IPharmacyRepository {
  constructor(private readonly pool: pg.Pool) {}

  private mapUserAuthRow(row: any, isDemoPharmacy = false): StoredUserAuthRecord {
    const rawData = (row.data ?? {}) as AppUser;
    const role = normalizeRole(row.role ?? rawData.role);
    const status =
      row.status === 'ACTIVE' || row.status === 'SUSPENDED' || row.status === 'REMOVED'
        ? row.status
        : getMemberStatus(rawData);
    const user: AppUser = sanitizeUserForClient(
      {
        ...rawData,
        id: String(row.id),
        pharmacyId: String(row.pharmacy_id),
        username: String(row.username ?? rawData.username ?? 'user').trim().toLowerCase(),
        role,
        status,
        active: status === 'ACTIVE',
      },
      isDemoPharmacy
    );
    return {
      user,
      pinHash: row.pin_hash ?? null,
      pinProofKey: row.pin_proof_key ?? null,
      passwordHash: row.password_hash ?? null,
      inviteTokenHash: row.invite_token_hash ?? null,
      inviteExpiresAt: row.invite_expires_at ? new Date(row.invite_expires_at).toISOString() : null,
      sessionVersion: Number(row.session_version ?? 1),
      failedPinAttempts: Number(row.failed_pin_attempts ?? 0),
      lockedUntil: row.locked_until ? new Date(row.locked_until).toISOString() : null,
    };
  }

  private async assertTenantIdFreeOrOwned(
    client: pg.PoolClient,
    table:
      | 'app_users'
      | 'suppliers'
      | 'products'
      | 'batches'
      | 'purchases'
      | 'sales'
      | 'stock_adjustments'
      | 'audit_logs',
    id: string,
    pharmacyId: string
  ): Promise<boolean> {
    const existing = await client.query(`SELECT pharmacy_id FROM ${table} WHERE id = $1`, [id]);
    if ((existing.rowCount ?? 0) === 0) return false;
    if (String(existing.rows[0].pharmacy_id) !== pharmacyId) {
      throw new Error('تعارض أمني: معرّف السجل ينتمي إلى صيدلية أخرى.');
    }
    return true;
  }

  async findPharmacyByPhone(
    phone: string
  ): Promise<{ pharmacy: PharmacyProfile; passwordHash: string } | null> {
    const clean = phone.trim();
    const egCheck = validateEgyptianMobile(clean);
    const res = egCheck.valid
      ? await this.pool.query(
          `SELECT id, name, phone, address, is_demo, owner_user_id, password_hash, created_at
           FROM pharmacies
           WHERE phone = ANY($1::text[])
           LIMIT 1`,
          [[clean, egCheck.local11, egCheck.e164, egCheck.whatsapp, egCheck.national10]]
        )
      : await this.pool.query(
          `SELECT id, name, phone, address, is_demo, owner_user_id, password_hash, created_at
           FROM pharmacies
           WHERE phone = $1`,
          [clean]
        );
    if (res.rowCount === 0) return null;
    const row = res.rows[0];
    return {
      pharmacy: {
        id: row.id,
        name: row.name,
        phone: row.phone,
        address: row.address,
        isDemo: row.is_demo,
        ...(row.owner_user_id ? { ownerUserId: String(row.owner_user_id) } : {}),
        createdAt: new Date(row.created_at).toISOString(),
      },
      passwordHash: row.password_hash,
    };
  }

  async findPharmacyById(pharmacyId: string): Promise<PharmacyProfile | null> {
    const res = await this.pool.query(
      `SELECT id, name, phone, address, is_demo, owner_user_id, created_at FROM pharmacies WHERE id = $1`,
      [pharmacyId]
    );
    if (res.rowCount === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      address: row.address,
      isDemo: row.is_demo,
      ...(row.owner_user_id ? { ownerUserId: String(row.owner_user_id) } : {}),
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async getSyncRevision(pharmacyId: string): Promise<number> {
    const res = await this.pool.query(
      `SELECT sync_revision FROM pharmacies WHERE id = $1`,
      [pharmacyId]
    );
    if (res.rowCount === 0) {
      throw new Error('الصيدلية غير موجودة.');
    }
    return Number(res.rows[0].sync_revision ?? 1);
  }

  async createPharmacyWithSnapshot(params: {
    pharmacy: PharmacyProfile;
    passwordHash: string;
    ownerUserId?: string;
    markRbacMigrated?: boolean;
    users: AppUser[];
    userCredentials?: UserCredentialSeed[];
    suppliers: Supplier[];
    products: Product[];
    batches: Batch[];
    purchases: PurchaseInvoice[];
    sales: SaleInvoice[];
    auditLogs: AuditLogEntry[];
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const initialNextSaleSeq = computeNextSaleReceiptSeq(params.sales, 1001);
      await client.query(
        `INSERT INTO pharmacies (id, name, phone, address, is_demo, password_hash, owner_user_id, rbac_migrated_at, created_at, next_sale_seq)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          params.pharmacy.id,
          params.pharmacy.name,
          params.pharmacy.phone,
          params.pharmacy.address,
          Boolean(params.pharmacy.isDemo),
          params.passwordHash,
          params.ownerUserId ?? null,
          params.markRbacMigrated === false ? null : new Date().toISOString(),
          params.pharmacy.createdAt,
          initialNextSaleSeq,
        ]
      );

      const credMap = new Map<string, UserCredentialSeed>();
      for (const c of params.userCredentials ?? []) {
        credMap.set(c.userId, c);
      }

      for (const u of params.users) {
        const cred = credMap.get(u.id);
        const role = normalizeRole(u.role);
        const status = getMemberStatus(u);
        const username = (u.username || 'staff').trim().toLowerCase();
        const storedUser: AppUser = sanitizeUserForClient(
          { ...u, pharmacyId: params.pharmacy.id, role, status, active: status === 'ACTIVE', username },
          Boolean(params.pharmacy.isDemo)
        );
        await client.query(
          `INSERT INTO app_users
             (id, pharmacy_id, data, role, status, username, pin_hash, pin_proof_key, password_hash, session_version, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NOW())`,
          [
            storedUser.id,
            params.pharmacy.id,
            JSON.stringify(storedUser),
            role,
            status,
            username,
            cred?.pinHash ?? null,
            cred?.pinProofKey ?? null,
            cred?.passwordHash ?? null,
          ]
        );
      }

      await this.insertCollectionEntities(client, params.pharmacy.id, {
        suppliers: params.suppliers,
        products: params.products,
        batches: params.batches,
        purchases: params.purchases,
        sales: params.sales,
        adjustments: [],
        auditLogs: params.auditLogs,
      });

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Safe backup restore:
   * - Never deletes or overwrites `app_users` or `audit_logs`.
   * - Enforces strict tenant isolation so cross-tenant IDs cannot be overwritten.
   * - Appends a server-authored `BACKUP_RESTORED` audit entry.
   */
  async replacePharmacySnapshot(
    pharmacyId: string,
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>,
    actor: AppUser
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const tbl of [
        'suppliers',
        'products',
        'batches',
        'purchases',
        'sales',
        'stock_adjustments',
      ]) {
        await client.query(`DELETE FROM ${tbl} WHERE pharmacy_id = $1`, [pharmacyId]);
      }

      const dedupedSales = deduplicateChronologicalSaleReceipts(snapshot.sales ?? [], 1001);

      await this.insertCollectionEntities(client, pharmacyId, {
        suppliers: snapshot.suppliers ?? [],
        products: snapshot.products ?? [],
        batches: snapshot.batches ?? [],
        purchases: snapshot.purchases ?? [],
        sales: dedupedSales.sales,
        adjustments: snapshot.adjustments ?? [],
        auditLogs: snapshot.auditLogs ?? [],
      });

      const nowIso = new Date().toISOString();
      const restoreLog: AuditLogEntry = {
        id: randomUUID(),
        pharmacyId,
        action: 'BACKUP_RESTORED',
        entityType: 'Pharmacy',
        entityId: pharmacyId,
        summary: `استعادة نسخة احتياطية بواسطة ${actor.name} (${(snapshot.products ?? []).length} صنف، ${(snapshot.sales ?? []).length} فاتورة بيع)`,
        userId: actor.id,
        userName: actor.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        after: {
          productsCount: (snapshot.products ?? []).length,
          batchesCount: (snapshot.batches ?? []).length,
          salesCount: (snapshot.sales ?? []).length,
          purchasesCount: (snapshot.purchases ?? []).length,
          suppliersCount: (snapshot.suppliers ?? []).length,
          adjustmentsCount: (snapshot.adjustments ?? []).length,
        },
        createdAt: nowIso,
        receivedAt: nowIso,
      };
      await client.query(
        `INSERT INTO audit_logs (id, pharmacy_id, data, created_at)
         VALUES ($1, $2, $3, $4)`,
        [restoreLog.id, pharmacyId, JSON.stringify(restoreLog), nowIso]
      );

      await client.query(
        `UPDATE pharmacies
         SET sync_revision = sync_revision + 1,
             next_sale_seq = GREATEST(next_sale_seq, $2)
         WHERE id = $1`,
        [pharmacyId, dedupedSales.nextSaleSeq]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async insertCollectionEntities(
    client: pg.PoolClient,
    pharmacyId: string,
    collections: {
      suppliers: Supplier[];
      products: Product[];
      batches: Batch[];
      purchases: PurchaseInvoice[];
      sales: SaleInvoice[];
      adjustments: StockAdjustment[];
      auditLogs: AuditLogEntry[];
    }
  ) {
    for (const s of collections.suppliers) {
      await this.assertTenantIdFreeOrOwned(client, 'suppliers', s.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO suppliers (id, pharmacy_id, data) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
         WHERE suppliers.pharmacy_id = $2`,
        [s.id, pharmacyId, JSON.stringify({ ...s, pharmacyId })]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: المورد ينتمي إلى صيدلية أخرى.');
    }
    for (const p of collections.products) {
      await this.assertTenantIdFreeOrOwned(client, 'products', p.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO products (id, pharmacy_id, barcode, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET barcode = EXCLUDED.barcode, data = EXCLUDED.data, updated_at = NOW()
         WHERE products.pharmacy_id = $2`,
        [p.id, pharmacyId, p.barcode ?? '', JSON.stringify({ ...p, pharmacyId })]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: الصنف ينتمي إلى صيدلية أخرى.');
    }
    for (const b of collections.batches) {
      await this.assertTenantIdFreeOrOwned(client, 'batches', b.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO batches (id, pharmacy_id, product_id, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
         WHERE batches.pharmacy_id = $2`,
        [b.id, pharmacyId, b.productId, JSON.stringify({ ...b, pharmacyId })]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: التشغيلة تنتمي إلى صيدلية أخرى.');
    }
    for (const pur of collections.purchases) {
      await this.assertTenantIdFreeOrOwned(client, 'purchases', pur.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO purchases (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data
         WHERE purchases.pharmacy_id = $2`,
        [pur.id, pharmacyId, JSON.stringify({ ...pur, pharmacyId }), pur.createdAt]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: فاتورة المشتريات تنتمي إلى صيدلية أخرى.');
    }
    for (const sale of collections.sales) {
      await this.assertTenantIdFreeOrOwned(client, 'sales', sale.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO sales (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data
         WHERE sales.pharmacy_id = $2`,
        [sale.id, pharmacyId, JSON.stringify({ ...sale, pharmacyId }), sale.createdAt]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: فاتورة البيع تنتمي إلى صيدلية أخرى.');
    }
    for (const adj of collections.adjustments) {
      await this.assertTenantIdFreeOrOwned(client, 'stock_adjustments', adj.id, pharmacyId);
      const res = await client.query(
        `INSERT INTO stock_adjustments (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data
         WHERE stock_adjustments.pharmacy_id = $2`,
        [adj.id, pharmacyId, JSON.stringify({ ...adj, pharmacyId }), adj.createdAt]
      );
      if (res.rowCount === 0) throw new Error('تعارض أمني: تسوية المخزون تنتمي إلى صيدلية أخرى.');
    }
    for (const log of collections.auditLogs) {
      const exists = await this.assertTenantIdFreeOrOwned(client, 'audit_logs', log.id, pharmacyId);
      if (!exists) {
        await client.query(
          `INSERT INTO audit_logs (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [log.id, pharmacyId, JSON.stringify({ ...log, pharmacyId }), log.createdAt]
        );
      }
    }
  }

  async getPharmacySnapshot(pharmacyId: string): Promise<PharmacySnapshot> {
    const phRes = await this.pool.query(
      `SELECT id, name, phone, address, is_demo, owner_user_id, sync_revision, next_sale_seq, created_at FROM pharmacies WHERE id = $1`,
      [pharmacyId]
    );
    if (phRes.rowCount === 0) {
      throw new Error('الصيدلية غير موجودة.');
    }
    const phRow = phRes.rows[0];
    const pharmacy: PharmacyProfile = {
      id: phRow.id,
      name: phRow.name,
      phone: phRow.phone,
      address: phRow.address,
      isDemo: phRow.is_demo,
      ...(phRow.owner_user_id ? { ownerUserId: String(phRow.owner_user_id) } : {}),
      createdAt: new Date(phRow.created_at).toISOString(),
    };
    const syncRevision = Number(phRow.sync_revision ?? 1);
    const isDemo = Boolean(pharmacy.isDemo);

    const [usersRes, supRes, prodRes, batchRes, purRes, salesRes, adjRes, audRes] =
      await Promise.all([
        this.pool.query(
          `SELECT id, pharmacy_id, data, role, status, username FROM app_users WHERE pharmacy_id = $1`,
          [pharmacyId]
        ),
        this.pool.query(`SELECT data FROM suppliers WHERE pharmacy_id = $1`, [pharmacyId]),
        this.pool.query(`SELECT data FROM products WHERE pharmacy_id = $1`, [pharmacyId]),
        this.pool.query(`SELECT data FROM batches WHERE pharmacy_id = $1`, [pharmacyId]),
        this.pool.query(
          `SELECT data FROM purchases WHERE pharmacy_id = $1 ORDER BY created_at DESC LIMIT 500`,
          [pharmacyId]
        ),
        this.pool.query(
          `SELECT data FROM sales WHERE pharmacy_id = $1 ORDER BY created_at DESC LIMIT 1000`,
          [pharmacyId]
        ),
        this.pool.query(
          `SELECT data FROM stock_adjustments WHERE pharmacy_id = $1 ORDER BY created_at DESC LIMIT 500`,
          [pharmacyId]
        ),
        this.pool.query(
          `SELECT data FROM audit_logs WHERE pharmacy_id = $1 ORDER BY created_at DESC LIMIT 500`,
          [pharmacyId]
        ),
      ]);

    const users = usersRes.rows.map((r) => {
      const raw = r.data as AppUser;
      const role = normalizeRole(r.role ?? raw.role);
      const status =
        r.status === 'ACTIVE' || r.status === 'SUSPENDED' || r.status === 'REMOVED'
          ? r.status
          : getMemberStatus(raw);
      return sanitizeUserForClient(
        {
          ...raw,
          id: String(r.id),
          pharmacyId: String(r.pharmacy_id),
          role,
          status,
          active: status === 'ACTIVE',
          username: String(r.username ?? raw.username ?? 'user').trim().toLowerCase(),
        },
        isDemo
      );
    });

    const allSales = salesRes.rows.map((r) => r.data as SaleInvoice);
    const nextSaleSeq = computeNextSaleReceiptSeq(allSales, Number(phRow.next_sale_seq ?? 1001));

    return {
      pharmacy,
      users,
      suppliers: supRes.rows.map((r) => r.data as Supplier),
      products: prodRes.rows.map((r) => r.data as Product),
      batches: batchRes.rows.map((r) => r.data as Batch),
      purchases: purRes.rows.map((r) => r.data as PurchaseInvoice),
      sales: allSales,
      adjustments: adjRes.rows.map((r) => r.data as StockAdjustment),
      auditLogs: audRes.rows.map((r) => r.data as AuditLogEntry),
      syncRevision,
      nextSaleSeq,
      serverTimestamp: new Date().toISOString(),
    };
  }

  private async writeRejectionAuditLog(
    pharmacyId: string,
    op: SyncOperation,
    reason: string,
    actorFallback: { id: string; name: string }
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const log: AuditLogEntry = {
      id: randomUUID(),
      pharmacyId,
      action: 'OPERATION_REJECTED',
      entityType: 'SyncOperation',
      entityId: op.id,
      summary: `رفض عملية مزامنة (${op.type}): ${reason}`,
      userId: actorFallback.id,
      userName: actorFallback.name,
      actorType: 'USER',
      result: 'DENIED',
      source: 'DEVICE_SYNC',
      after: { opType: op.type, claimedUserId: op.userId, reason },
      createdAt: op.clientTimestamp || nowIso,
      receivedAt: nowIso,
    };
    try {
      await this.pool.query(
        `INSERT INTO audit_logs (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)`,
        [log.id, pharmacyId, JSON.stringify(log), nowIso]
      );
    } catch {
      // Never mask the primary sync conflict response if rejection logging fails
    }
  }

  async applySyncOperations(
    pharmacyId: string,
    operations: SyncOperation[],
    syncAuth: SyncAuthContext
  ): Promise<SyncBatchResult> {
    const appliedIds: string[] = [];
    const skippedDuplicateIds: string[] = [];
    const conflicts: { operationId: string; reason: string }[] = [];
    const reassignedReceipts: Record<string, string> = {};
    let syncRevision = 1;
    let nextSaleSeq = 1001;

    const client = await this.pool.connect();
    try {
      for (const op of operations) {
        let rejectionReason: string | null = null;
        let rejectionActor = {
          id: syncAuth.requestingUser.id,
          name: syncAuth.requestingUser.name,
        };

        await client.query('BEGIN');
        try {
          // 1. Idempotency & Cross-Tenant Check
          const dupCheck = await client.query(
            `SELECT pharmacy_id FROM processed_sync_ops WHERE operation_id = $1`,
            [op.id]
          );
          if ((dupCheck.rowCount ?? 0) > 0) {
            if (String(dupCheck.rows[0].pharmacy_id) !== pharmacyId) {
              rejectionReason = 'تعارض أمني: معرّف العملية ينتمي إلى صيدلية أخرى.';
              throw new Error(rejectionReason);
            }
            skippedDuplicateIds.push(op.id);
            await client.query('COMMIT');
            continue;
          }

          // 2. Reject team mutations over offline sync channel
          const requiredPerm = getRequiredPermissionsForSyncOp(op);
          if (requiredPerm === 'FORBIDDEN') {
            rejectionReason = 'إدارة الفريق والصلاحيات تتم عبر الخادم مباشرة.';
            throw new Error(rejectionReason);
          }

          // 3. Resolve & authenticate the acting user inside this tenant
          const actorRes = await client.query(
            `SELECT id, pharmacy_id, data, role, status, username, pin_hash, pin_proof_key, password_hash,
                    invite_token_hash, invite_expires_at, session_version, failed_pin_attempts, locked_until
             FROM app_users WHERE id = $1 AND pharmacy_id = $2`,
            [op.userId, pharmacyId]
          );
          if ((actorRes.rowCount ?? 0) === 0) {
            rejectionReason = 'المستخدم المنفذ للعملية غير موجود ضمن هذه الصيدلية.';
            throw new Error(rejectionReason);
          }
          const actorRec = this.mapUserAuthRow(actorRes.rows[0], syncAuth.isDemoPharmacy);
          rejectionActor = { id: actorRec.user.id, name: actorRec.user.name };

          // 4. Verify session attribution rules
          if (syncAuth.sessionMode === 'PERSONAL' && op.userId !== syncAuth.requestingUser.id) {
            rejectionReason = 'لا يمكن تنفيذ عمليات باسم مستخدم آخر من جلسة شخصية.';
            throw new Error(rejectionReason);
          }
          if (
            syncAuth.sessionMode === 'TERMINAL' &&
            op.userId !== syncAuth.requestingUser.id &&
            !syncAuth.isDemoPharmacy &&
            actorRec.pinProofKey
          ) {
            if (!verifySyncOperationActorProof(actorRec.pinProofKey, op)) {
              rejectionReason = 'تعذر التحقق من توقيع المستخدم الأصلي للعملية.';
              throw new Error(rejectionReason);
            }
          }

          // 5. Enforce active account & effective permission check
          if (!isMemberActive(actorRec.user)) {
            rejectionReason = 'حساب المستخدم موقوف أو تمت إزالته ولا يمكن تطبيق عملياته.';
            throw new Error(rejectionReason);
          }
          if (!hasAnyPermission(actorRec.user, requiredPerm.anyOf)) {
            rejectionReason = `ليست لديك الصلاحية اللازمة لتنفيذ (${op.type}).`;
            throw new Error(rejectionReason);
          }

          await this.applySingleOperation(client, pharmacyId, op, actorRec.user, reassignedReceipts);

          await client.query(
            `INSERT INTO processed_sync_ops (operation_id, pharmacy_id, op_type) VALUES ($1, $2, $3)`,
            [op.id, pharmacyId, op.type]
          );

          const revRes = await client.query(
            `UPDATE pharmacies SET sync_revision = sync_revision + 1 WHERE id = $1 RETURNING sync_revision`,
            [pharmacyId]
          );
          if ((revRes.rowCount ?? 0) > 0) {
            syncRevision = Number(revRes.rows[0].sync_revision);
          }

          await client.query('COMMIT');
          appliedIds.push(op.id);
        } catch (opErr) {
          await client.query('ROLLBACK');
          const reason = opErr instanceof Error ? opErr.message : 'خطأ أثناء تطبيق العملية';
          conflicts.push({ operationId: op.id, reason });
          if (rejectionReason) {
            await this.writeRejectionAuditLog(pharmacyId, op, reason, rejectionActor);
          }
        }
      }

      const curMeta = await client.query(
        `SELECT sync_revision, next_sale_seq FROM pharmacies WHERE id = $1`,
        [pharmacyId]
      );
      if ((curMeta.rowCount ?? 0) > 0) {
        if (appliedIds.length === 0) {
          syncRevision = Number(curMeta.rows[0].sync_revision ?? 1);
        }
        nextSaleSeq = Math.max(1001, Number(curMeta.rows[0].next_sale_seq ?? 1001));
      }
    } finally {
      client.release();
    }

    return {
      appliedIds,
      skippedDuplicateIds,
      conflicts,
      syncRevision,
      nextSaleSeq,
      ...(Object.keys(reassignedReceipts).length > 0 ? { reassignedReceipts } : {}),
      serverTimestamp: new Date().toISOString(),
    };
  }

  private async insertAuditEntry(
    client: pg.PoolClient,
    pharmacyId: string,
    entry: AuditLogEntry
  ): Promise<void> {
    const exists = await this.assertTenantIdFreeOrOwned(client, 'audit_logs', entry.id, pharmacyId);
    if (!exists) {
      await client.query(
        `INSERT INTO audit_logs (id, pharmacy_id, data, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [entry.id, pharmacyId, JSON.stringify({ ...entry, pharmacyId }), entry.createdAt]
      );
    }
  }

  private async applySingleOperation(
    client: pg.PoolClient,
    pharmacyId: string,
    op: SyncOperation,
    actor: AppUser,
    reassignedReceipts: Record<string, string>
  ): Promise<void> {
    const payload = op.payload as Record<string, any>;
    const receivedAt = new Date().toISOString();
    const clientAudit = payload.auditLog as AuditLogEntry | undefined;
    let derivedAudit: AuditLogEntry | null = null;

    const stampAudit = (base: Omit<AuditLogEntry, 'pharmacyId' | 'userId' | 'userName' | 'actorType' | 'result' | 'source' | 'receivedAt'>): AuditLogEntry => ({
      ...base,
      pharmacyId,
      userId: actor.id,
      userName: actor.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'DEVICE_SYNC',
      receivedAt,
    });

    switch (op.type) {
      case 'UPSERT_PRODUCT': {
        const incoming = payload.product as Product;
        await this.assertTenantIdFreeOrOwned(client, 'products', incoming.id, pharmacyId);
        const existingRes = await client.query(
          `SELECT data FROM products WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [incoming.id, pharmacyId]
        );
        const existingProduct =
          (existingRes.rowCount ?? 0) > 0 ? (existingRes.rows[0].data as Product) : null;

        const product: Product = { ...incoming, pharmacyId };
        const upsertRes = await client.query(
          `INSERT INTO products (id, pharmacy_id, barcode, data, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (id) DO UPDATE SET barcode = EXCLUDED.barcode, data = EXCLUDED.data, updated_at = NOW()
           WHERE products.pharmacy_id = $2`,
          [product.id, pharmacyId, product.barcode ?? '', JSON.stringify(product)]
        );
        if (upsertRes.rowCount === 0) {
          throw new Error('تعارض أمني: الصنف ينتمي إلى صيدلية أخرى.');
        }

        if (payload.initialBatch) {
          const b: Batch = { ...(payload.initialBatch as Batch), pharmacyId };
          await this.assertTenantIdFreeOrOwned(client, 'batches', b.id, pharmacyId);
          const bRes = await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
             WHERE batches.pharmacy_id = $2`,
            [b.id, pharmacyId, b.productId, JSON.stringify(b)]
          );
          if (bRes.rowCount === 0) {
            throw new Error('تعارض أمني: التشغيلة تنتمي إلى صيدلية أخرى.');
          }
        }

        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'PRODUCT_UPSERTED',
          entityType: 'Product',
          entityId: product.id,
          summary:
            clientAudit?.summary ??
            `${existingProduct ? 'تعديل بيانات صنف' : 'إضافة صنف جديد'}: ${product.name}`,
          before: existingProduct
            ? {
                name: existingProduct.name,
                barcode: existingProduct.barcode,
                defaultBoxSalePrice: existingProduct.defaultBoxSalePrice,
                reorderLevelBoxes: existingProduct.reorderLevelBoxes,
              }
            : undefined,
          after: {
            name: product.name,
            barcode: product.barcode,
            defaultBoxSalePrice: product.defaultBoxSalePrice,
            reorderLevelBoxes: product.reorderLevelBoxes,
          },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });

        // Explicit PRICE_CHANGED audit record when selling price changed
        if (
          existingProduct &&
          Math.abs(existingProduct.defaultBoxSalePrice - product.defaultBoxSalePrice) > 0.001
        ) {
          await this.insertAuditEntry(
            client,
            pharmacyId,
            stampAudit({
              id: randomUUID(),
              action: 'PRICE_CHANGED',
              entityType: 'Product',
              entityId: product.id,
              summary: `تغيير سعر البيع للصنف "${product.name}" من ${existingProduct.defaultBoxSalePrice} ج.م إلى ${product.defaultBoxSalePrice} ج.م`,
              before: { defaultBoxSalePrice: existingProduct.defaultBoxSalePrice },
              after: { defaultBoxSalePrice: product.defaultBoxSalePrice },
              createdAt: op.clientTimestamp,
            })
          );
        }
        break;
      }

      case 'DELETE_PRODUCT': {
        const productId = String(payload.productId);
        const existingRes = await client.query(
          `SELECT data FROM products WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [productId, pharmacyId]
        );
        const existingProduct =
          (existingRes.rowCount ?? 0) > 0 ? (existingRes.rows[0].data as Product) : null;
        await client.query(`DELETE FROM batches WHERE pharmacy_id = $1 AND product_id = $2`, [
          pharmacyId,
          productId,
        ]);
        await client.query(`DELETE FROM products WHERE pharmacy_id = $1 AND id = $2`, [
          pharmacyId,
          productId,
        ]);
        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'PRODUCT_DELETED',
          entityType: 'Product',
          entityId: productId,
          summary:
            clientAudit?.summary ??
            `حذف الصنف: ${existingProduct?.name ?? productId}`,
          before: existingProduct
            ? {
                name: existingProduct.name,
                barcode: existingProduct.barcode,
                defaultBoxSalePrice: existingProduct.defaultBoxSalePrice,
              }
            : undefined,
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      case 'UPSERT_SUPPLIER': {
        const incoming = payload.supplier as Supplier;
        await this.assertTenantIdFreeOrOwned(client, 'suppliers', incoming.id, pharmacyId);
        const existingRes = await client.query(
          `SELECT data FROM suppliers WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [incoming.id, pharmacyId]
        );
        const existingSup =
          (existingRes.rowCount ?? 0) > 0 ? (existingRes.rows[0].data as Supplier) : null;
        const supplier: Supplier = { ...incoming, pharmacyId };
        const res = await client.query(
          `INSERT INTO suppliers (id, pharmacy_id, data, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
           WHERE suppliers.pharmacy_id = $2`,
          [supplier.id, pharmacyId, JSON.stringify(supplier)]
        );
        if (res.rowCount === 0) {
          throw new Error('تعارض أمني: المورد ينتمي إلى صيدلية أخرى.');
        }
        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'SUPPLIER_UPSERTED',
          entityType: 'Supplier',
          entityId: supplier.id,
          summary: `${existingSup ? 'تعديل بيانات مورد' : 'إضافة مورد جديد'}: ${supplier.name}`,
          before: existingSup
            ? { name: existingSup.name, phone: existingSup.phone, balanceDue: existingSup.balanceDue }
            : undefined,
          after: { name: supplier.name, phone: supplier.phone, balanceDue: supplier.balanceDue },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      case 'RECORD_SUPPLIER_PAYMENT': {
        const supplierId = String(payload.supplierId);
        const amount = roundMoney(Math.max(0, Number(payload.amount || 0)));
        const res = await client.query(
          `SELECT data FROM suppliers WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [supplierId, pharmacyId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new Error('المورد غير موجود ضمن هذه الصيدلية.');
        }
        const sup = res.rows[0].data as Supplier;
        const prevBalance = sup.balanceDue;
        sup.balanceDue = roundMoney(Math.max(0, sup.balanceDue - amount));
        sup.updatedAt = op.clientTimestamp;
        await client.query(
          `UPDATE suppliers SET data = $1, updated_at = NOW() WHERE id = $2 AND pharmacy_id = $3`,
          [JSON.stringify(sup), supplierId, pharmacyId]
        );
        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'SUPPLIER_PAYMENT',
          entityType: 'Supplier',
          entityId: sup.id,
          summary: `سداد دفعة ${amount} ج.م للمورد "${sup.name}" (المتبقي: ${sup.balanceDue} ج.م)`,
          before: { balanceDue: prevBalance },
          after: { balanceDue: sup.balanceDue, paidAmount: amount },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      case 'CREATE_SALE': {
        const incomingSale = payload.sale as SaleInvoice;
        await this.assertTenantIdFreeOrOwned(client, 'sales', incomingSale.id, pharmacyId);

        // Lock pharmacy row to serialize concurrent receipt number allocation
        const phSeqRes = await client.query(
          `SELECT next_sale_seq FROM pharmacies WHERE id = $1 FOR UPDATE`,
          [pharmacyId]
        );
        let nextSeq = Math.max(1001, Number(phSeqRes.rows[0]?.next_sale_seq ?? 1001));

        const existingSaleRes = await client.query(
          `SELECT data->>'receiptNumber' AS receipt_number FROM sales WHERE id = $1 AND pharmacy_id = $2`,
          [incomingSale.id, pharmacyId]
        );

        let authoritativeReceipt: string;
        let wasReassigned = false;

        if ((existingSaleRes.rowCount ?? 0) > 0) {
          authoritativeReceipt = String(
            existingSaleRes.rows[0].receipt_number || incomingSale.receiptNumber || ''
          ).trim();
        } else {
          const candidateReceipt = (incomingSale.receiptNumber ?? '').trim();
          const collision = candidateReceipt
            ? await client.query(
                `SELECT 1 FROM sales WHERE pharmacy_id = $1 AND id <> $2 AND (data->>'receiptNumber') = $3 LIMIT 1`,
                [pharmacyId, incomingSale.id, candidateReceipt]
              )
            : { rowCount: 1 };

          if (!candidateReceipt || (collision.rowCount ?? 0) > 0) {
            let assigned = '';
            while (!assigned) {
              const candidate = formatSaleReceiptNumber(nextSeq);
              nextSeq += 1;
              const check = await client.query(
                `SELECT 1 FROM sales WHERE pharmacy_id = $1 AND (data->>'receiptNumber') = $2 LIMIT 1`,
                [pharmacyId, candidate]
              );
              if ((check.rowCount ?? 0) === 0) {
                assigned = candidate;
              }
            }
            authoritativeReceipt = assigned;
            reassignedReceipts[incomingSale.id] = assigned;
            wasReassigned = true;
          } else {
            authoritativeReceipt = candidateReceipt;
            const parsed = parseSaleReceiptSeq(candidateReceipt);
            if (parsed !== null && parsed + 1 > nextSeq) {
              nextSeq = parsed + 1;
            }
          }
        }

        await client.query(
          `UPDATE pharmacies SET next_sale_seq = GREATEST(next_sale_seq, $1) WHERE id = $2`,
          [nextSeq, pharmacyId]
        );

        // Enforce canonical actor attribution & recompute COGS / netProfit from authoritative DB batches
        const sale: SaleInvoice = {
          ...incomingSale,
          pharmacyId,
          receiptNumber: authoritativeReceipt,
          createdByUserId: actor.id,
          createdByUserName: actor.name,
        };

        let serverTotalCogs = 0;
        const recomputedItems = [];

        for (const item of sale.items ?? []) {
          const prodRes = await client.query(
            `SELECT data FROM products WHERE id = $1 AND pharmacy_id = $2`,
            [item.productId, pharmacyId]
          );
          if ((prodRes.rowCount ?? 0) === 0) {
            throw new Error(`الصنف غير موجود ضمن هذه الصيدلية (${item.productName}).`);
          }
          const product = prodRes.rows[0].data as Product;
          const basePerBox = Math.max(1, getBaseUnitsPerBox(product));

          let itemCogs = 0;
          const recomputedAllocs = [];
          for (const alloc of item.allocations ?? []) {
            const bRes = await client.query(
              `SELECT data FROM batches WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
              [alloc.batchId, pharmacyId]
            );
            if ((bRes.rowCount ?? 0) === 0) {
              throw new Error(`التشغيلة غير موجودة ضمن هذه الصيدلية (${alloc.batchNumber}).`);
            }
            const batch = bRes.rows[0].data as Batch;
            const deducted = Math.max(0, Math.round(alloc.deductedBaseUnits));
            batch.quantityBaseUnits = Math.max(0, batch.quantityBaseUnits - deducted);
            batch.updatedAt = op.clientTimestamp;
            await client.query(
              `UPDATE batches SET data = $1, updated_at = NOW() WHERE id = $2 AND pharmacy_id = $3`,
              [JSON.stringify(batch), batch.id, pharmacyId]
            );

            itemCogs += (batch.netCostPerBox * deducted) / basePerBox;
            recomputedAllocs.push({
              ...alloc,
              deductedBaseUnits: deducted,
              netCostPerBox: batch.netCostPerBox,
            });
          }

          itemCogs = roundMoney(itemCogs);
          serverTotalCogs += itemCogs;
          const unitQty = item.unitQuantity > 0 ? item.unitQuantity : 1;
          recomputedItems.push({
            ...item,
            unitNetCost: roundMoney(itemCogs / unitQty),
            lineProfit: roundMoney(item.lineTotal - itemCogs),
            allocations: recomputedAllocs,
          });
        }

        sale.items = recomputedItems;
        sale.totalCogs = roundMoney(serverTotalCogs);
        sale.netProfit = roundMoney(sale.totalAmount - sale.totalCogs);

        await client.query(
          `INSERT INTO sales (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [sale.id, pharmacyId, JSON.stringify(sale), sale.createdAt]
        );

        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'SALE_CREATED',
          entityType: 'SaleInvoice',
          entityId: sale.id,
          summary: wasReassigned
            ? `بيع فاتورة ${sale.receiptNumber} بقيمة ${sale.totalAmount} ج.م (${sale.items.length} أصناف)`
            : (clientAudit?.summary ??
              `بيع فاتورة ${sale.receiptNumber} بقيمة ${sale.totalAmount} ج.م (${sale.items.length} أصناف)`),
          after: {
            receiptNumber: sale.receiptNumber,
            totalAmount: sale.totalAmount,
            discountTotal: sale.discountTotal,
            payments: sale.payments,
            itemCount: sale.items.length,
          },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      case 'RETURN_SALE':
      case 'VOID_SALE': {
        const originalSaleId = String(payload.originalSaleId);
        const sRes = await client.query(
          `SELECT data FROM sales WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [originalSaleId, pharmacyId]
        );
        if ((sRes.rowCount ?? 0) === 0) {
          throw new Error('فاتورة البيع غير موجودة ضمن هذه الصيدلية.');
        }
        const origSale = sRes.rows[0].data as SaleInvoice;
        if (origSale.status === 'COMPLETED') {
          const prevStatus = origSale.status;
          origSale.status = op.type === 'VOID_SALE' ? 'VOIDED' : 'RETURNED';
          // Preserve original createdByUserId / createdByUserName untouched!
          origSale.statusChangedAt = op.clientTimestamp;
          origSale.statusChangedByUserId = actor.id;
          origSale.statusChangedByUserName = actor.name;
          await client.query(
            `UPDATE sales SET data = $1 WHERE id = $2 AND pharmacy_id = $3`,
            [JSON.stringify(origSale), originalSaleId, pharmacyId]
          );

          for (const item of origSale.items) {
            for (const alloc of item.allocations) {
              const bRes = await client.query(
                `SELECT data FROM batches WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
                [alloc.batchId, pharmacyId]
              );
              if ((bRes.rowCount ?? 0) > 0) {
                const batch = bRes.rows[0].data as Batch;
                batch.quantityBaseUnits += alloc.deductedBaseUnits;
                batch.updatedAt = op.clientTimestamp;
                await client.query(
                  `UPDATE batches SET data = $1, updated_at = NOW() WHERE id = $2 AND pharmacy_id = $3`,
                  [JSON.stringify(batch), batch.id, pharmacyId]
                );
              }
            }
          }

          derivedAudit = stampAudit({
            id: clientAudit?.id ?? randomUUID(),
            action: op.type === 'VOID_SALE' ? 'SALE_VOIDED' : 'SALE_RETURNED',
            entityType: 'SaleInvoice',
            entityId: origSale.id,
            summary:
              clientAudit?.summary ??
              `${op.type === 'VOID_SALE' ? 'إلغاء فاتورة' : 'مرتجع عميل للفاتورة'} ${origSale.receiptNumber} (${origSale.totalAmount} ج.م)`,
            before: {
              status: prevStatus,
              totalAmount: origSale.totalAmount,
              payments: origSale.payments,
              createdByUserId: origSale.createdByUserId,
            },
            after: {
              status: origSale.status,
              statusChangedByUserId: actor.id,
              statusChangedByUserName: actor.name,
            },
            createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
          });
        }
        break;
      }

      case 'RECEIVE_PURCHASE': {
        const incomingPurchase = payload.purchase as PurchaseInvoice;
        await this.assertTenantIdFreeOrOwned(client, 'purchases', incomingPurchase.id, pharmacyId);
        const purchase: PurchaseInvoice = {
          ...incomingPurchase,
          pharmacyId,
          createdByUserId: actor.id,
          createdByUserName: actor.name,
        };

        const updatedBatches = (payload.batches ?? []) as Batch[];
        for (const rawBatch of updatedBatches) {
          const b: Batch = { ...rawBatch, pharmacyId };
          await this.assertTenantIdFreeOrOwned(client, 'batches', b.id, pharmacyId);
          const bRes = await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
             WHERE batches.pharmacy_id = $2`,
            [b.id, pharmacyId, b.productId, JSON.stringify(b)]
          );
          if (bRes.rowCount === 0) {
            throw new Error('تعارض أمني: التشغيلة تنتمي إلى صيدلية أخرى.');
          }
        }

        if (Array.isArray(payload.updatedProducts) && payload.updatedProducts.length > 0) {
          for (const rawProd of payload.updatedProducts as Product[]) {
            const existingRes = await client.query(
              `SELECT data FROM products WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
              [rawProd.id, pharmacyId]
            );
            if ((existingRes.rowCount ?? 0) === 0) continue;
            const existingProd = existingRes.rows[0].data as Product;
            const priceChanged =
              Math.abs(existingProd.defaultBoxSalePrice - rawProd.defaultBoxSalePrice) > 0.001;
            if (priceChanged && !hasAnyPermission(actor, ['PURCHASE_EDIT_PRICE', 'CATALOG_EDIT'])) {
              throw new Error('ليست لديك صلاحية تعديل أسعار البيع أثناء استلام المشتريات.');
            }
            const nextProd: Product = { ...rawProd, pharmacyId };
            await client.query(
              `UPDATE products SET data = $1, updated_at = NOW() WHERE id = $2 AND pharmacy_id = $3`,
              [JSON.stringify(nextProd), nextProd.id, pharmacyId]
            );
            if (priceChanged) {
              await this.insertAuditEntry(
                client,
                pharmacyId,
                stampAudit({
                  id: randomUUID(),
                  action: 'PRICE_CHANGED',
                  entityType: 'Product',
                  entityId: nextProd.id,
                  summary: `تحديث سعر البيع للصنف "${nextProd.name}" من ${existingProd.defaultBoxSalePrice} ج.م إلى ${nextProd.defaultBoxSalePrice} ج.م (فاتورة شراء ${purchase.invoiceNumber})`,
                  before: { defaultBoxSalePrice: existingProd.defaultBoxSalePrice },
                  after: { defaultBoxSalePrice: nextProd.defaultBoxSalePrice },
                  createdAt: op.clientTimestamp,
                })
              );
            }
          }
        }

        if (payload.updatedSupplier) {
          const sup: Supplier = { ...(payload.updatedSupplier as Supplier), pharmacyId };
          await this.assertTenantIdFreeOrOwned(client, 'suppliers', sup.id, pharmacyId);
          const sRes = await client.query(
            `INSERT INTO suppliers (id, pharmacy_id, data, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
             WHERE suppliers.pharmacy_id = $2`,
            [sup.id, pharmacyId, JSON.stringify(sup)]
          );
          if (sRes.rowCount === 0) {
            throw new Error('تعارض أمني: المورد ينتمي إلى صيدلية أخرى.');
          }
        }

        const pRes = await client.query(
          `INSERT INTO purchases (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data
           WHERE purchases.pharmacy_id = $2`,
          [purchase.id, pharmacyId, JSON.stringify(purchase), purchase.createdAt]
        );
        if (pRes.rowCount === 0) {
          throw new Error('تعارض أمني: فاتورة المشتريات تنتمي إلى صيدلية أخرى.');
        }

        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: purchase.isReturn ? 'PURCHASE_RETURNED' : 'PURCHASE_RECEIVED',
          entityType: 'PurchaseInvoice',
          entityId: purchase.id,
          summary:
            clientAudit?.summary ??
            `${purchase.isReturn ? 'مرتجع مشتريات' : 'استلام فاتورة مشتريات'} ${purchase.invoiceNumber} - ${purchase.supplierName} (${purchase.subtotalCost} ج.م)`,
          after: {
            invoiceNumber: purchase.invoiceNumber,
            supplierName: purchase.supplierName,
            subtotalCost: purchase.subtotalCost,
            paidAmount: purchase.paidAmount,
            remainingAmount: purchase.remainingAmount,
            itemCount: purchase.items.length,
          },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      case 'ADJUST_STOCK': {
        const incomingAdj = payload.adjustment as StockAdjustment;
        await this.assertTenantIdFreeOrOwned(client, 'stock_adjustments', incomingAdj.id, pharmacyId);
        const adjustment: StockAdjustment = {
          ...incomingAdj,
          pharmacyId,
          createdByUserId: actor.id,
          createdByUserName: actor.name,
        };

        let prevQty = adjustment.previousBaseUnits;
        let nextQty = adjustment.newBaseUnits;

        if (payload.updatedBatch) {
          const updatedBatch: Batch = { ...(payload.updatedBatch as Batch), pharmacyId };
          await this.assertTenantIdFreeOrOwned(client, 'batches', updatedBatch.id, pharmacyId);
          const prevRes = await client.query(
            `SELECT data FROM batches WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
            [updatedBatch.id, pharmacyId]
          );
          if ((prevRes.rowCount ?? 0) > 0) {
            prevQty = (prevRes.rows[0].data as Batch).quantityBaseUnits;
          }
          nextQty = updatedBatch.quantityBaseUnits;
          const bRes = await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
             WHERE batches.pharmacy_id = $2`,
            [updatedBatch.id, pharmacyId, updatedBatch.productId, JSON.stringify(updatedBatch)]
          );
          if (bRes.rowCount === 0) {
            throw new Error('تعارض أمني: التشغيلة تنتمي إلى صيدلية أخرى.');
          }
        }

        await client.query(
          `INSERT INTO stock_adjustments (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [adjustment.id, pharmacyId, JSON.stringify(adjustment), adjustment.createdAt]
        );

        derivedAudit = stampAudit({
          id: clientAudit?.id ?? randomUUID(),
          action: 'STOCK_ADJUSTED',
          entityType: 'Batch',
          entityId: adjustment.batchId,
          summary:
            clientAudit?.summary ??
            `تسوية مخزون للصنف "${adjustment.productName}" (تشغيلة ${adjustment.batchNumber})`,
          before: { batchNumber: adjustment.batchNumber, quantityBaseUnits: prevQty },
          after: {
            batchNumber: adjustment.batchNumber,
            quantityBaseUnits: nextQty,
            deltaBaseUnits: nextQty - prevQty,
            reason: adjustment.reason,
          },
          createdAt: clientAudit?.createdAt ?? op.clientTimestamp,
        });
        break;
      }

      default:
        throw new Error(`نوع عملية غير مدعوم: ${op.type}`);
    }

    if (derivedAudit) {
      await this.insertAuditEntry(client, pharmacyId, derivedAudit);
    }
  }

  // --- Auth & Team Management Repository Methods ---

  async findUserAuthRecordById(
    pharmacyId: string,
    userId: string
  ): Promise<StoredUserAuthRecord | null> {
    const res = await this.pool.query(
      `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
              u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
              u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
              p.is_demo
       FROM app_users u
       JOIN pharmacies p ON p.id = u.pharmacy_id
       WHERE u.pharmacy_id = $1 AND u.id = $2`,
      [pharmacyId, userId]
    );
    if (res.rowCount === 0) return null;
    return this.mapUserAuthRow(res.rows[0], Boolean(res.rows[0].is_demo));
  }

  async findUserAuthRecordByUsername(
    pharmacyId: string,
    username: string
  ): Promise<StoredUserAuthRecord | null> {
    const res = await this.pool.query(
      `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
              u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
              u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
              p.is_demo
       FROM app_users u
       JOIN pharmacies p ON p.id = u.pharmacy_id
       WHERE u.pharmacy_id = $1 AND lower(u.username) = lower($2)
       ORDER BY (u.status = 'ACTIVE') DESC
       LIMIT 1`,
      [pharmacyId, username.trim()]
    );
    if (res.rowCount === 0) return null;
    return this.mapUserAuthRow(res.rows[0], Boolean(res.rows[0].is_demo));
  }

  async findUserAuthRecordByPhone(
    pharmacyId: string,
    phone: string
  ): Promise<StoredUserAuthRecord | null> {
    const clean = phone.trim();
    const egCheck = validateEgyptianMobile(clean);
    const res = egCheck.valid
      ? await this.pool.query(
          `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
                  u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
                  u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
                  p.is_demo
           FROM app_users u
           JOIN pharmacies p ON p.id = u.pharmacy_id
           WHERE u.pharmacy_id = $1 AND (u.data->>'phone') = ANY($2::text[])
           ORDER BY (u.status = 'ACTIVE') DESC
           LIMIT 1`,
          [pharmacyId, [clean, egCheck.e164, egCheck.local11, egCheck.whatsapp, egCheck.national10]]
        )
      : await this.pool.query(
          `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
                  u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
                  u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
                  p.is_demo
           FROM app_users u
           JOIN pharmacies p ON p.id = u.pharmacy_id
           WHERE u.pharmacy_id = $1 AND (u.data->>'phone') = $2
           ORDER BY (u.status = 'ACTIVE') DESC
           LIMIT 1`,
          [pharmacyId, clean]
        );
    if (res.rowCount === 0) return null;
    return this.mapUserAuthRow(res.rows[0], Boolean(res.rows[0].is_demo));
  }

  async findUserByInviteHash(
    pharmacyId: string,
    inviteTokenHash: string
  ): Promise<StoredUserAuthRecord | null> {
    const res = await this.pool.query(
      `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
              u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
              u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
              p.is_demo
       FROM app_users u
       JOIN pharmacies p ON p.id = u.pharmacy_id
       WHERE u.pharmacy_id = $1 AND u.invite_token_hash = $2`,
      [pharmacyId, inviteTokenHash]
    );
    if (res.rowCount === 0) return null;
    return this.mapUserAuthRow(res.rows[0], Boolean(res.rows[0].is_demo));
  }

  async listPharmacyUserAuthRecords(pharmacyId: string): Promise<StoredUserAuthRecord[]> {
    const res = await this.pool.query(
      `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
              u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
              u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
              p.is_demo
       FROM app_users u
       JOIN pharmacies p ON p.id = u.pharmacy_id
       WHERE u.pharmacy_id = $1
       ORDER BY (u.role = 'OWNER') DESC, (u.role = 'ADMIN') DESC, (u.status = 'ACTIVE') DESC, u.id ASC`,
      [pharmacyId]
    );
    return res.rows.map((r) => this.mapUserAuthRow(r, Boolean(r.is_demo)));
  }

  async findPrimaryOwnerAuthRecord(pharmacyId: string): Promise<StoredUserAuthRecord | null> {
    const res = await this.pool.query(
      `SELECT u.id, u.pharmacy_id, u.data, u.role, u.status, u.username,
              u.pin_hash, u.pin_proof_key, u.password_hash, u.invite_token_hash,
              u.invite_expires_at, u.session_version, u.failed_pin_attempts, u.locked_until,
              p.is_demo, p.owner_user_id
       FROM app_users u
       JOIN pharmacies p ON p.id = u.pharmacy_id
       WHERE u.pharmacy_id = $1 AND u.role = 'OWNER' AND u.status = 'ACTIVE'
       ORDER BY (u.id = p.owner_user_id) DESC, u.id ASC
       LIMIT 1`,
      [pharmacyId]
    );
    if (res.rowCount === 0) return null;
    return this.mapUserAuthRow(res.rows[0], Boolean(res.rows[0].is_demo));
  }

  async createTeamMember(params: {
    pharmacyId: string;
    user: AppUser;
    pinHash?: string | null;
    pinProofKey?: string | null;
    passwordHash?: string | null;
    inviteTokenHash?: string | null;
    inviteExpiresAt?: string | null;
    auditLog: AuditLogEntry;
  }): Promise<{ user: AppUser; syncRevision: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const role = normalizeRole(params.user.role);
      const status = getMemberStatus(params.user);
      const username = params.user.username.trim().toLowerCase();
      const storedUser: AppUser = sanitizeUserForClient(
        { ...params.user, pharmacyId: params.pharmacyId, role, status, active: status === 'ACTIVE', username },
        false
      );

      await client.query(
        `INSERT INTO app_users
           (id, pharmacy_id, data, role, status, username, pin_hash, pin_proof_key, password_hash,
            invite_token_hash, invite_expires_at, session_version, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, NOW())`,
        [
          storedUser.id,
          params.pharmacyId,
          JSON.stringify(storedUser),
          role,
          status,
          username,
          params.pinHash ?? null,
          params.pinProofKey ?? null,
          params.passwordHash ?? null,
          params.inviteTokenHash ?? null,
          params.inviteExpiresAt ?? null,
        ]
      );

      await this.insertAuditEntry(client, params.pharmacyId, params.auditLog);

      const revRes = await client.query(
        `UPDATE pharmacies SET sync_revision = sync_revision + 1 WHERE id = $1 RETURNING sync_revision`,
        [params.pharmacyId]
      );
      await client.query('COMMIT');
      return {
        user: storedUser,
        syncRevision: Number(revRes.rows[0]?.sync_revision ?? 1),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateTeamMember(params: {
    pharmacyId: string;
    userId: string;
    user: AppUser;
    pinHash?: string | null;
    pinProofKey?: string | null;
    passwordHash?: string | null;
    inviteTokenHash?: string | null;
    inviteExpiresAt?: string | null;
    bumpSessionVersion: boolean;
    resetFailedAttempts?: boolean;
    auditLogs: AuditLogEntry[];
  }): Promise<{ user: AppUser; sessionVersion: number; syncRevision: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const role = normalizeRole(params.user.role);
      const status = getMemberStatus(params.user);
      const username = params.user.username.trim().toLowerCase();
      const storedUser: AppUser = sanitizeUserForClient(
        { ...params.user, pharmacyId: params.pharmacyId, role, status, active: status === 'ACTIVE', username },
        false
      );

      const sets: string[] = [
        'data = $1',
        'role = $2',
        'status = $3',
        'username = $4',
        'updated_at = NOW()',
      ];
      const values: unknown[] = [JSON.stringify(storedUser), role, status, username];
      let idx = 5;

      if (params.pinHash !== undefined) {
        sets.push(`pin_hash = $${idx++}`);
        values.push(params.pinHash);
      }
      if (params.pinProofKey !== undefined) {
        sets.push(`pin_proof_key = $${idx++}`);
        values.push(params.pinProofKey);
      }
      if (params.passwordHash !== undefined) {
        sets.push(`password_hash = $${idx++}`);
        values.push(params.passwordHash);
      }
      if (params.inviteTokenHash !== undefined) {
        sets.push(`invite_token_hash = $${idx++}`);
        values.push(params.inviteTokenHash);
      }
      if (params.inviteExpiresAt !== undefined) {
        sets.push(`invite_expires_at = $${idx++}`);
        values.push(params.inviteExpiresAt);
      }
      if (params.bumpSessionVersion) {
        sets.push('session_version = session_version + 1');
      }
      if (params.resetFailedAttempts) {
        sets.push('failed_pin_attempts = 0', 'locked_until = NULL');
      }

      values.push(params.userId, params.pharmacyId);
      const uRes = await client.query(
        `UPDATE app_users SET ${sets.join(', ')} WHERE id = $${idx++} AND pharmacy_id = $${idx} RETURNING session_version`,
        values
      );
      if ((uRes.rowCount ?? 0) === 0) {
        throw new Error('المستخدم غير موجود ضمن هذه الصيدلية.');
      }

      for (const log of params.auditLogs) {
        await this.insertAuditEntry(client, params.pharmacyId, log);
      }

      const revRes = await client.query(
        `UPDATE pharmacies SET sync_revision = sync_revision + 1 WHERE id = $1 RETURNING sync_revision`,
        [params.pharmacyId]
      );
      await client.query('COMMIT');
      return {
        user: storedUser,
        sessionVersion: Number(uRes.rows[0].session_version ?? 1),
        syncRevision: Number(revRes.rows[0]?.sync_revision ?? 1),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteTeamMember(params: {
    pharmacyId: string;
    userId: string;
    auditLog: AuditLogEntry;
  }): Promise<{ deletedUserId: string; syncRevision: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const targetRes = await client.query(
        `SELECT id, role, status FROM app_users WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
        [params.userId, params.pharmacyId]
      );
      if ((targetRes.rowCount ?? 0) === 0) {
        throw new Error('المستخدم غير موجود ضمن هذه الصيدلية.');
      }
      const targetRow = targetRes.rows[0];

      const phRes = await client.query(
        `SELECT owner_user_id FROM pharmacies WHERE id = $1 FOR UPDATE`,
        [params.pharmacyId]
      );
      if (String(phRes.rows[0]?.owner_user_id ?? '') === params.userId) {
        throw new Error('لا يمكن حذف مالك الصيدلية الرئيسي.');
      }

      if (String(targetRow.role) === 'OWNER') {
        const countRes = await client.query(
          `SELECT COUNT(*)::int AS c FROM app_users WHERE pharmacy_id = $1 AND id <> $2 AND role = 'OWNER' AND status = 'ACTIVE'`,
          [params.pharmacyId, params.userId]
        );
        if (Number(countRes.rows[0]?.c ?? 0) < 1) {
          throw new Error('يجب أن تحتفظ الصيدلية بمالك نشط واحد على الأقل.');
        }
      }

      await client.query(`DELETE FROM app_users WHERE id = $1 AND pharmacy_id = $2`, [
        params.userId,
        params.pharmacyId,
      ]);

      await this.insertAuditEntry(client, params.pharmacyId, params.auditLog);

      const revRes = await client.query(
        `UPDATE pharmacies SET sync_revision = sync_revision + 1 WHERE id = $1 RETURNING sync_revision`,
        [params.pharmacyId]
      );
      await client.query('COMMIT');
      return {
        deletedUserId: params.userId,
        syncRevision: Number(revRes.rows[0]?.sync_revision ?? 1),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async recordPinAttemptResult(params: {
    pharmacyId: string;
    userId: string;
    success: boolean;
    maxAttempts?: number;
    lockDurationMs?: number;
    lockoutAuditLog?: AuditLogEntry;
  }): Promise<{ failedAttempts: number; lockedUntil: string | null }> {
    const maxAttempts = params.maxAttempts ?? 5;
    const lockMs = params.lockDurationMs ?? 5 * 60 * 1000;

    if (params.success) {
      await this.pool.query(
        `UPDATE app_users SET failed_pin_attempts = 0, locked_until = NULL
         WHERE id = $1 AND pharmacy_id = $2`,
        [params.userId, params.pharmacyId]
      );
      return { failedAttempts: 0, lockedUntil: null };
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const cur = await client.query(
        `SELECT failed_pin_attempts FROM app_users WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
        [params.userId, params.pharmacyId]
      );
      if ((cur.rowCount ?? 0) === 0) {
        await client.query('COMMIT');
        return { failedAttempts: 0, lockedUntil: null };
      }
      const nextAttempts = Number(cur.rows[0].failed_pin_attempts ?? 0) + 1;
      let lockedUntil: string | null = null;
      if (nextAttempts >= maxAttempts) {
        lockedUntil = new Date(Date.now() + lockMs).toISOString();
      }
      await client.query(
        `UPDATE app_users SET failed_pin_attempts = $1, locked_until = $2
         WHERE id = $3 AND pharmacy_id = $4`,
        [nextAttempts, lockedUntil, params.userId, params.pharmacyId]
      );
      if (lockedUntil && params.lockoutAuditLog) {
        await this.insertAuditEntry(client, params.pharmacyId, params.lockoutAuditLog);
      }
      await client.query('COMMIT');
      return { failedAttempts: nextAttempts, lockedUntil };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async appendServerAuditLog(pharmacyId: string, log: AuditLogEntry): Promise<void> {
    await this.pool.query(
      `INSERT INTO audit_logs (id, pharmacy_id, data, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [log.id, pharmacyId, JSON.stringify({ ...log, pharmacyId }), log.createdAt]
    );
  }

  async queryAuditLogs(params: {
    pharmacyId: string;
    userId?: string;
    action?: string;
    category?: AuditLogCategory;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogPageResult> {
    const conds: string[] = ['pharmacy_id = $1'];
    const values: unknown[] = [params.pharmacyId];
    let idx = 2;
    if (params.userId) {
      conds.push(`data->>'userId' = $${idx++}`);
      values.push(params.userId);
    }
    if (params.action) {
      conds.push(`data->>'action' = $${idx++}`);
      values.push(params.action);
    }
    if (params.from) {
      const fromDate = new Date(params.from);
      if (!Number.isNaN(fromDate.getTime())) {
        conds.push(`created_at >= $${idx++}`);
        values.push(fromDate.toISOString());
      }
    }
    if (params.to) {
      const toDate = new Date(params.to);
      if (!Number.isNaN(toDate.getTime())) {
        conds.push(`created_at <= $${idx++}`);
        values.push(toDate.toISOString());
      }
    }
    if (params.category === 'SALES') {
      conds.push(`data->>'action' IN ('SALE_CREATED','SALE_RETURNED','SALE_VOIDED')`);
    } else if (params.category === 'INVENTORY') {
      conds.push(
        `data->>'action' IN ('PRODUCT_UPSERTED','PRODUCT_DELETED','PRICE_CHANGED','STOCK_ADJUSTED','PURCHASE_RECEIVED','PURCHASE_RETURNED','SUPPLIER_UPSERTED','SUPPLIER_PAYMENT')`
      );
    } else if (params.category === 'TEAM') {
      conds.push(
        `(data->>'action' LIKE 'USER_%' OR data->>'action' IN ('ROLES_MIGRATED','OPERATION_REJECTED','BACKUP_RESTORED'))`
      );
    }

    const whereSql = conds.join(' AND ');
    const countRes = await this.pool.query(
      `SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${whereSql}`,
      values
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rawLimit = Number(params.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 40;
    const rawOffset = Number(params.offset);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const pageValues = [...values, limit, offset];
    const res = await this.pool.query(
      `SELECT data FROM audit_logs WHERE ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${idx} OFFSET $${idx + 1}`,
      pageValues
    );
    const logs = res.rows.map((r) => r.data as AuditLogEntry);
    const nextOffset = offset + logs.length;

    return {
      logs,
      total,
      hasMore: nextOffset < total,
      nextOffset,
    };
  }
}
