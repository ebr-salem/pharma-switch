import type pg from 'pg';
import {
  roundMoney,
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
  IPharmacyRepository,
  PharmacySnapshot,
  SyncBatchResult,
} from '../../domain/repositories/IPharmacyRepository.js';

export class PostgresPharmacyRepository implements IPharmacyRepository {
  constructor(private readonly pool: pg.Pool) {}

  async findPharmacyByPhone(
    phone: string
  ): Promise<{ pharmacy: PharmacyProfile; passwordHash: string } | null> {
    const res = await this.pool.query(
      `SELECT id, name, phone, address, is_demo, password_hash, created_at FROM pharmacies WHERE phone = $1`,
      [phone]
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
        createdAt: new Date(row.created_at).toISOString(),
      },
      passwordHash: row.password_hash,
    };
  }

  async findPharmacyById(pharmacyId: string): Promise<PharmacyProfile | null> {
    const res = await this.pool.query(
      `SELECT id, name, phone, address, is_demo, created_at FROM pharmacies WHERE id = $1`,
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
    users: AppUser[];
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
      await client.query(
        `INSERT INTO pharmacies (id, name, phone, address, is_demo, password_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          params.pharmacy.id,
          params.pharmacy.name,
          params.pharmacy.phone,
          params.pharmacy.address,
          Boolean(params.pharmacy.isDemo),
          params.passwordHash,
          params.pharmacy.createdAt,
        ]
      );

      await this.insertCollectionEntities(client, params.pharmacy.id, {
        users: params.users,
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

  async replacePharmacySnapshot(
    pharmacyId: string,
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const tbl of [
        'app_users',
        'suppliers',
        'products',
        'batches',
        'purchases',
        'sales',
        'stock_adjustments',
        'audit_logs',
      ]) {
        await client.query(`DELETE FROM ${tbl} WHERE pharmacy_id = $1`, [pharmacyId]);
      }

      await this.insertCollectionEntities(client, pharmacyId, {
        users: snapshot.users ?? [],
        suppliers: snapshot.suppliers ?? [],
        products: snapshot.products ?? [],
        batches: snapshot.batches ?? [],
        purchases: snapshot.purchases ?? [],
        sales: snapshot.sales ?? [],
        adjustments: snapshot.adjustments ?? [],
        auditLogs: snapshot.auditLogs ?? [],
      });

      await client.query(
        `UPDATE pharmacies SET sync_revision = sync_revision + 1 WHERE id = $1`,
        [pharmacyId]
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
      users: AppUser[];
      suppliers: Supplier[];
      products: Product[];
      batches: Batch[];
      purchases: PurchaseInvoice[];
      sales: SaleInvoice[];
      adjustments: StockAdjustment[];
      auditLogs: AuditLogEntry[];
    }
  ) {
    for (const u of collections.users) {
      await client.query(
        `INSERT INTO app_users (id, pharmacy_id, data) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [u.id, pharmacyId, JSON.stringify({ ...u, pharmacyId })]
      );
    }
    for (const s of collections.suppliers) {
      await client.query(
        `INSERT INTO suppliers (id, pharmacy_id, data) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [s.id, pharmacyId, JSON.stringify({ ...s, pharmacyId })]
      );
    }
    for (const p of collections.products) {
      await client.query(
        `INSERT INTO products (id, pharmacy_id, barcode, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET barcode = EXCLUDED.barcode, data = EXCLUDED.data, updated_at = NOW()`,
        [p.id, pharmacyId, p.barcode ?? '', JSON.stringify({ ...p, pharmacyId })]
      );
    }
    for (const b of collections.batches) {
      await client.query(
        `INSERT INTO batches (id, pharmacy_id, product_id, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [b.id, pharmacyId, b.productId, JSON.stringify({ ...b, pharmacyId })]
      );
    }
    for (const pur of collections.purchases) {
      await client.query(
        `INSERT INTO purchases (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [pur.id, pharmacyId, JSON.stringify({ ...pur, pharmacyId }), pur.createdAt]
      );
    }
    for (const sale of collections.sales) {
      await client.query(
        `INSERT INTO sales (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [sale.id, pharmacyId, JSON.stringify({ ...sale, pharmacyId }), sale.createdAt]
      );
    }
    for (const adj of collections.adjustments) {
      await client.query(
        `INSERT INTO stock_adjustments (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [adj.id, pharmacyId, JSON.stringify({ ...adj, pharmacyId }), adj.createdAt]
      );
    }
    for (const log of collections.auditLogs) {
      await client.query(
        `INSERT INTO audit_logs (id, pharmacy_id, data, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
        [log.id, pharmacyId, JSON.stringify({ ...log, pharmacyId }), log.createdAt]
      );
    }
  }

  async getPharmacySnapshot(pharmacyId: string): Promise<PharmacySnapshot> {
    const phRes = await this.pool.query(
      `SELECT id, name, phone, address, is_demo, sync_revision, created_at FROM pharmacies WHERE id = $1`,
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
      createdAt: new Date(phRow.created_at).toISOString(),
    };
    const syncRevision = Number(phRow.sync_revision ?? 1);

    const [usersRes, supRes, prodRes, batchRes, purRes, salesRes, adjRes, audRes] =
      await Promise.all([
        this.pool.query(`SELECT data FROM app_users WHERE pharmacy_id = $1`, [pharmacyId]),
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

    return {
      pharmacy,
      users: usersRes.rows.map((r) => r.data as AppUser),
      suppliers: supRes.rows.map((r) => r.data as Supplier),
      products: prodRes.rows.map((r) => r.data as Product),
      batches: batchRes.rows.map((r) => r.data as Batch),
      purchases: purRes.rows.map((r) => r.data as PurchaseInvoice),
      sales: salesRes.rows.map((r) => r.data as SaleInvoice),
      adjustments: adjRes.rows.map((r) => r.data as StockAdjustment),
      auditLogs: audRes.rows.map((r) => r.data as AuditLogEntry),
      syncRevision,
      serverTimestamp: new Date().toISOString(),
    };
  }

  async applySyncOperations(
    pharmacyId: string,
    operations: SyncOperation[]
  ): Promise<SyncBatchResult> {
    const appliedIds: string[] = [];
    const skippedDuplicateIds: string[] = [];
    const conflicts: { operationId: string; reason: string }[] = [];
    let syncRevision = 1;

    const client = await this.pool.connect();
    try {
      for (const op of operations) {
        await client.query('BEGIN');
        try {
          // 1. Idempotency Check: Never apply the same UUID operation twice!
          const dupCheck = await client.query(
            `SELECT operation_id FROM processed_sync_ops WHERE operation_id = $1`,
            [op.id]
          );
          if ((dupCheck.rowCount ?? 0) > 0) {
            skippedDuplicateIds.push(op.id);
            await client.query('COMMIT');
            continue;
          }

          await this.applySingleOperation(client, pharmacyId, op);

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
          conflicts.push({
            operationId: op.id,
            reason: opErr instanceof Error ? opErr.message : 'خطأ أثناء تطبيق العملية',
          });
        }
      }

      if (appliedIds.length === 0) {
        const curRev = await client.query(
          `SELECT sync_revision FROM pharmacies WHERE id = $1`,
          [pharmacyId]
        );
        syncRevision = Number(curRev.rows[0]?.sync_revision ?? 1);
      }
    } finally {
      client.release();
    }

    return {
      appliedIds,
      skippedDuplicateIds,
      conflicts,
      syncRevision,
      serverTimestamp: new Date().toISOString(),
    };
  }

  private async applySingleOperation(
    client: pg.PoolClient,
    pharmacyId: string,
    op: SyncOperation
  ): Promise<void> {
    const payload = op.payload as Record<string, any>;

    switch (op.type) {
      case 'UPSERT_PRODUCT': {
        const product = payload.product as Product;
        await client.query(
          `INSERT INTO products (id, pharmacy_id, barcode, data, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (id) DO UPDATE SET barcode = EXCLUDED.barcode, data = EXCLUDED.data, updated_at = NOW()`,
          [product.id, pharmacyId, product.barcode ?? '', JSON.stringify(product)]
        );
        if (payload.initialBatch) {
          const b = payload.initialBatch as Batch;
          await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
            [b.id, pharmacyId, b.productId, JSON.stringify(b)]
          );
        }
        break;
      }

      case 'DELETE_PRODUCT': {
        const productId = String(payload.productId);
        await client.query(`DELETE FROM batches WHERE pharmacy_id = $1 AND product_id = $2`, [
          pharmacyId,
          productId,
        ]);
        await client.query(`DELETE FROM products WHERE pharmacy_id = $1 AND id = $2`, [
          pharmacyId,
          productId,
        ]);
        break;
      }

      case 'UPSERT_SUPPLIER': {
        const supplier = payload.supplier as Supplier;
        await client.query(
          `INSERT INTO suppliers (id, pharmacy_id, data, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [supplier.id, pharmacyId, JSON.stringify(supplier)]
        );
        break;
      }

      case 'RECORD_SUPPLIER_PAYMENT': {
        const supplierId = String(payload.supplierId);
        const amount = Number(payload.amount || 0);
        const res = await client.query(
          `SELECT data FROM suppliers WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [supplierId, pharmacyId]
        );
        if ((res.rowCount ?? 0) > 0) {
          const sup = res.rows[0].data as Supplier;
          sup.balanceDue = roundMoney(Math.max(0, sup.balanceDue - amount));
          sup.updatedAt = op.clientTimestamp;
          await client.query(`UPDATE suppliers SET data = $1, updated_at = NOW() WHERE id = $2`, [
            JSON.stringify(sup),
            supplierId,
          ]);
        }
        break;
      }

      case 'CREATE_SALE': {
        const sale = payload.sale as SaleInvoice;
        // Deduct batch quantities atomically
        for (const item of sale.items) {
          for (const alloc of item.allocations) {
            const bRes = await client.query(
              `SELECT data FROM batches WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
              [alloc.batchId, pharmacyId]
            );
            if ((bRes.rowCount ?? 0) > 0) {
              const batch = bRes.rows[0].data as Batch;
              batch.quantityBaseUnits = Math.max(
                0,
                batch.quantityBaseUnits - alloc.deductedBaseUnits
              );
              batch.updatedAt = op.clientTimestamp;
              await client.query(
                `UPDATE batches SET data = $1, updated_at = NOW() WHERE id = $2`,
                [JSON.stringify(batch), batch.id]
              );
            }
          }
        }
        await client.query(
          `INSERT INTO sales (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [sale.id, pharmacyId, JSON.stringify(sale), sale.createdAt]
        );
        break;
      }

      case 'RETURN_SALE':
      case 'VOID_SALE': {
        const originalSaleId = String(payload.originalSaleId);
        const sRes = await client.query(
          `SELECT data FROM sales WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
          [originalSaleId, pharmacyId]
        );
        if ((sRes.rowCount ?? 0) > 0) {
          const origSale = sRes.rows[0].data as SaleInvoice;
          if (origSale.status === 'COMPLETED') {
            origSale.status = op.type === 'VOID_SALE' ? 'VOIDED' : 'RETURNED';
            await client.query(`UPDATE sales SET data = $1 WHERE id = $2`, [
              JSON.stringify(origSale),
              originalSaleId,
            ]);
            // Restore deducted batch stock!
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
                    `UPDATE batches SET data = $1, updated_at = NOW() WHERE id = $2`,
                    [JSON.stringify(batch), batch.id]
                  );
                }
              }
            }
          }
        }
        break;
      }

      case 'RECEIVE_PURCHASE': {
        const purchase = payload.purchase as PurchaseInvoice;
        const updatedBatches = (payload.batches ?? []) as Batch[];
        for (const b of updatedBatches) {
          await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
            [b.id, pharmacyId, b.productId, JSON.stringify(b)]
          );
        }
        if (payload.updatedProducts) {
          for (const p of payload.updatedProducts as Product[]) {
            await client.query(
              `UPDATE products SET data = $1, updated_at = NOW() WHERE id = $2 AND pharmacy_id = $3`,
              [JSON.stringify(p), p.id, pharmacyId]
            );
          }
        }
        if (payload.updatedSupplier) {
          const sup = payload.updatedSupplier as Supplier;
          await client.query(
            `INSERT INTO suppliers (id, pharmacy_id, data, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
            [sup.id, pharmacyId, JSON.stringify(sup)]
          );
        }
        await client.query(
          `INSERT INTO purchases (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
          [purchase.id, pharmacyId, JSON.stringify(purchase), purchase.createdAt]
        );
        break;
      }

      case 'ADJUST_STOCK': {
        const adjustment = payload.adjustment as StockAdjustment;
        const updatedBatch = payload.updatedBatch as Batch;
        if (updatedBatch) {
          await client.query(
            `INSERT INTO batches (id, pharmacy_id, product_id, data, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
            [updatedBatch.id, pharmacyId, updatedBatch.productId, JSON.stringify(updatedBatch)]
          );
        }
        await client.query(
          `INSERT INTO stock_adjustments (id, pharmacy_id, data, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO NOTHING`,
          [adjustment.id, pharmacyId, JSON.stringify(adjustment), adjustment.createdAt]
        );
        break;
      }

      case 'UPSERT_USER': {
        const user = payload.user as AppUser;
        await client.query(
          `INSERT INTO app_users (id, pharmacy_id, data, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          [user.id, pharmacyId, JSON.stringify(user)]
        );
        break;
      }
    }

    if (payload.auditLog) {
      const log = payload.auditLog as AuditLogEntry;
      await client.query(
        `INSERT INTO audit_logs (id, pharmacy_id, data, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [log.id, pharmacyId, JSON.stringify(log), log.createdAt]
      );
    }
  }
}
