import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  signSyncOperationActorProof,
  verifyPinAgainstVerifier,
  type AppUser,
  type Batch,
  type Product,
  type SaleInvoice,
  type SyncOperation,
} from '@pharma/shared-domain';
import { buildApiApp } from '../app.js';
import { runMigrations } from '../infrastructure/db/migrations.js';
import { hashPassword } from '../infrastructure/security/passwordHasher.js';

const PG_HOST = process.env.TEST_PG_HOST ?? '127.0.0.1';
const PG_PORT = Number(process.env.TEST_PG_PORT ?? 55432);
const PG_USER = process.env.TEST_PG_USER ?? 'postgres';
const TEST_DB_NAME = `pharma_rbac_test_${Date.now()}`;
const JWT_SECRET = 'integration-test-jwt-secret-must-be-at-least-32-chars-long';

const authHeader = (token: string) => ({ authorization: `Bearer ${token}` });

describe('API RBAC, Security, Tenant Isolation, Accountability & Migration Integration Tests', () => {
  let adminPool: pg.Pool;
  let testPool: pg.Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    adminPool = new pg.Pool({
      connectionString: `postgresql://${PG_USER}@${PG_HOST}:${PG_PORT}/postgres`,
    });
    await adminPool.query(`CREATE DATABASE ${TEST_DB_NAME}`);

    testPool = new pg.Pool({
      connectionString: `postgresql://${PG_USER}@${PG_HOST}:${PG_PORT}/${TEST_DB_NAME}`,
    });
    await runMigrations(testPool);

    app = await buildApiApp({
      pool: testPool,
      jwtSecret: JWT_SECRET,
      allowedOrigins: ['http://localhost:5173'],
      logger: false,
    });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (testPool) {
      testPool.on('error', () => {});
      await testPool.end();
    }
    if (adminPool) {
      await adminPool.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
      await adminPool.end();
    }
  });

  async function registerPharmacy(phone: string, ownerName: string, ownerPin = '7391') {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        pharmacyName: `Pharmacy ${phone}`,
        ownerName,
        phone,
        password: 'strong-password-1',
        ownerPin,
        preloadEgyptianCatalog: false,
      },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as {
      token: string;
      snapshot: any;
      activeUserId: string;
      sessionMode: 'TERMINAL' | 'PERSONAL';
    };
  }

  async function createAndActivateMember(params: {
    ownerToken: string;
    phone: string;
    name: string;
    username: string;
    role: 'ADMIN' | 'STAFF';
    pinCode: string;
    permissionOverrides?: { granted: string[]; revoked: string[] };
  }) {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(params.ownerToken),
      payload: {
        name: params.name,
        username: params.username,
        role: params.role,
        permissionOverrides: params.permissionOverrides,
        generateInvite: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.inviteCode).toMatch(/^PS-[A-F0-9]{4}-[A-F0-9]{4}$/);

    const actRes = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-invite',
      payload: {
        phone: params.phone,
        inviteCode: created.inviteCode,
        password: `pw-${params.username}-123`,
        pinCode: params.pinCode,
      },
    });
    expect(actRes.statusCode).toBe(200);
    const activated = actRes.json();
    const activatedMember = (activated.snapshot.users as AppUser[]).find(
      (u) => u.id === created.member.id
    )!;
    return {
      member: activatedMember,
      token: activated.token as string,
      snapshot: activated.snapshot,
    };
  }

  it('runs the full Owner -> Admin invite/activation -> customize permissions -> revoke session -> enforce backend denial flow', async () => {
    const phA = await registerPharmacy('01010000001', 'Dr. Owner A', '7391');
    const pharmacyId = phA.snapshot.pharmacy.id;

    // Owner has zero plaintext pinCode stored or returned
    expect(phA.snapshot.users[0].pinCode).toBeUndefined();
    expect(phA.snapshot.users[0].pinVerifier?.algo).toBe('PBKDF2-SHA256');

    const admin = await createAndActivateMember({
      ownerToken: phA.token,
      phone: '01010000001',
      name: 'Dr. Sara Admin',
      username: 'sara_admin',
      role: 'ADMIN',
      pinCode: '8426',
    });

    // Admin has broad default permissions (can see audit logs, team members, accountability)
    expect((await app.inject({ method: 'GET', url: '/api/audit-logs', headers: authHeader(admin.token) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/team/members', headers: authHeader(admin.token) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/reports/team-accountability', headers: authHeader(admin.token) })).statusCode).toBe(200);

    // Owner revokes profit, audit log, and inventory adjust from Admin
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/team/members/${admin.member.id}`,
      headers: authHeader(phA.token),
      payload: {
        permissionOverrides: {
          granted: [],
          revoked: ['VIEW_PROFIT_NUMBERS', 'AUDIT_VIEW_ALL', 'INVENTORY_ADJUST'],
        },
      },
    });
    expect(patchRes.statusCode).toBe(200);

    // Old Admin JWT is immediately invalidated (session_version bumped)
    const oldTokenRes = await app.inject({
      method: 'GET',
      url: '/api/team/members',
      headers: authHeader(admin.token),
    });
    expect(oldTokenRes.statusCode).toBe(401);
    expect(oldTokenRes.json().code).toBe('SESSION_REVOKED');

    // Admin logs back in with personal username + password
    const reLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '01010000001',
        username: 'sara_admin',
        password: 'pw-sara_admin-123',
      },
    });
    expect(reLogin.statusCode).toBe(200);
    const freshAdminToken = reLogin.json().token as string;

    // Revoked permissions are strictly enforced server-side
    expect(
      (await app.inject({ method: 'GET', url: '/api/audit-logs', headers: authHeader(freshAdminToken) })).statusCode
    ).toBe(403);

    // Delegation guard: Admin without INVENTORY_ADJUST cannot grant it to a Staff member
    const badCreateStaff = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(freshAdminToken),
      payload: {
        name: 'Sneaky Staff',
        username: 'sneaky_staff',
        role: 'STAFF',
        permissionOverrides: { granted: ['INVENTORY_ADJUST'], revoked: [] },
        generateInvite: true,
      },
    });
    expect(badCreateStaff.statusCode).toBe(403);

    // Admin attempts unauthorized ADJUST_STOCK via sync push -> rejected & audited
    const adjOp: SyncOperation = {
      id: randomUUID(),
      pharmacyId,
      type: 'ADJUST_STOCK',
      payload: {
        adjustment: {
          id: randomUUID(),
          pharmacyId,
          productId: 'p-none',
          productName: 'Test',
          batchId: 'b-none',
          batchNumber: 'B1',
          previousBaseUnits: 10,
          newBaseUnits: 20,
          deltaBaseUnits: 10,
          reason: 'STOCKTAKE',
          createdByUserId: admin.member.id,
          createdByUserName: admin.member.name,
          createdAt: new Date().toISOString(),
        },
      },
      userId: admin.member.id,
      userName: admin.member.name,
      clientTimestamp: new Date().toISOString(),
      status: 'PENDING',
      retryCount: 0,
    };
    const pushDenied = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(freshAdminToken),
      payload: { operations: [adjOp] },
    });
    expect(pushDenied.statusCode).toBe(200);
    expect(pushDenied.json().conflicts).toHaveLength(1);
    expect(pushDenied.json().appliedIds).toHaveLength(0);

    // Audit log records the denied attempt
    const ownerAudit = await app.inject({
      method: 'GET',
      url: '/api/audit-logs?action=OPERATION_REJECTED',
      headers: authHeader(phA.token),
    });
    expect(ownerAudit.statusCode).toBe(200);
    expect(ownerAudit.json().logs.length).toBeGreaterThanOrEqual(1);
    expect(ownerAudit.json().logs[0].result).toBe('DENIED');

    // Accountability report redacts profit numbers for the restricted Admin
    const reportRes = await app.inject({
      method: 'GET',
      url: '/api/reports/team-accountability',
      headers: authHeader(freshAdminToken),
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.json().redacted.profitHidden).toBe(true);
    expect(reportRes.json().totals.completedNetProfit).toBeNull();
  });

  it('blocks every privilege escalation vector and protects the last valid Owner', async () => {
    const ph = await registerPharmacy('01020000002', 'Owner B', '7391');
    const pharmacyId = ph.snapshot.pharmacy.id;
    const ownerId = ph.activeUserId;

    const admin = await createAndActivateMember({
      ownerToken: ph.token,
      phone: '01020000002',
      name: 'Admin B',
      username: 'admin_b',
      role: 'ADMIN',
      pinCode: '5193',
    });

    const staff = await createAndActivateMember({
      ownerToken: ph.token,
      phone: '01020000002',
      name: 'Staff B',
      username: 'staff_b',
      role: 'STAFF',
      pinCode: '6284',
    });

    // Admin cannot create another Admin or Owner
    expect(
      (await app.inject({
        method: 'POST',
        url: '/api/team/members',
        headers: authHeader(admin.token),
        payload: { name: 'Rogue Admin', role: 'ADMIN', generateInvite: true },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: '/api/team/members',
        headers: authHeader(admin.token),
        payload: { name: 'Rogue Owner', role: 'OWNER', generateInvite: true },
      })).statusCode
    ).toBe(403);

    // Admin cannot modify or suspend Owner
    expect(
      (await app.inject({
        method: 'PATCH',
        url: `/api/team/members/${ownerId}`,
        headers: authHeader(admin.token),
        payload: { name: 'Hacked Owner' },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${ownerId}/status`,
        headers: authHeader(admin.token),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(403);

    // Admin cannot promote self or modify own permissions
    expect(
      (await app.inject({
        method: 'PATCH',
        url: `/api/team/members/${admin.member.id}`,
        headers: authHeader(admin.token),
        payload: { role: 'OWNER' },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'PATCH',
        url: `/api/team/members/${admin.member.id}`,
        headers: authHeader(admin.token),
        payload: { permissionOverrides: { granted: ['ADMIN_MANAGE'], revoked: [] } },
      })).statusCode
    ).toBe(403);

    // Staff cannot access team, audit, or backup restore endpoints
    expect((await app.inject({ method: 'GET', url: '/api/team/members', headers: authHeader(staff.token) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/audit-logs', headers: authHeader(staff.token) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/team/members', headers: authHeader(staff.token), payload: { name: 'Staff Attempt', role: 'STAFF' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/backup/restore', headers: authHeader(staff.token), payload: { snapshot: ph.snapshot } })).statusCode).toBe(403);

    // Last Owner cannot suspend or remove themselves
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${ownerId}/status`,
        headers: authHeader(ph.token),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${ownerId}/status`,
        headers: authHeader(ph.token),
        payload: { status: 'REMOVED' },
      })).statusCode
    ).toBe(403);

    // Sync push UPSERT_USER trying to promote Staff -> OWNER is rejected & ignored
    const upsertUserRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(staff.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId,
            type: 'UPSERT_USER',
            payload: { user: { ...staff.member, role: 'OWNER' } },
            userId: staff.member.id,
            userName: staff.member.name,
            clientTimestamp: new Date().toISOString(),
          },
        ],
      },
    });
    expect(upsertUserRes.statusCode).toBe(200);
    expect(upsertUserRes.json().conflicts).toHaveLength(1);
    const dbRoleCheck = await testPool.query(`SELECT role FROM app_users WHERE id = $1`, [staff.member.id]);
    expect(dbRoleCheck.rows[0].role).toBe('STAFF');
  });

  it('enforces strict tenant isolation, blocks cross-tenant sync ID collisions, and blocks demo IDOR', async () => {
    const phA = await registerPharmacy('01030000001', 'Owner ISO A', '7391');
    const phB = await registerPharmacy('01030000002', 'Owner ISO B', '8426');

    const staffA = await createAndActivateMember({
      ownerToken: phA.token,
      phone: '01030000001',
      name: 'Staff ISO A',
      username: 'staff_iso_a',
      role: 'STAFF',
      pinCode: '9173',
    });

    // Demo endpoint refuses to hand out token for real pharmacy A
    const demoIdor = await app.inject({
      method: 'POST',
      url: '/api/auth/demo',
      payload: { existingDemoId: phA.snapshot.pharmacy.id },
    });
    expect(demoIdor.statusCode).toBe(403);

    // Pharmacy B cannot edit or suspend Pharmacy A's staff
    expect(
      (await app.inject({
        method: 'PATCH',
        url: `/api/team/members/${staffA.member.id}`,
        headers: authHeader(phB.token),
        payload: { name: 'Cross-Tenant Attack' },
      })).statusCode
    ).toBe(404);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staffA.member.id}/status`,
        headers: authHeader(phB.token),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(404);

    // Owner A creates a product in Pharmacy A
    const prodId = `prod-${randomUUID()}`;
    const batchId = `batch-${randomUUID()}`;
    const product: Product = {
      id: prodId,
      pharmacyId: phA.snapshot.pharmacy.id,
      name: 'Panadol Extra',
      activeIngredient: 'Paracetamol',
      manufacturer: 'GSK',
      category: 'Pain',
      barcode: '6221044001125',
      stripsPerBox: 2,
      piecesPerStrip: 12,
      allowStripSale: true,
      allowPieceSale: false,
      defaultBoxSalePrice: 92,
      reorderLevelBoxes: 3,
      updatedAt: new Date().toISOString(),
    };
    const batch: Batch = {
      id: batchId,
      pharmacyId: phA.snapshot.pharmacy.id,
      productId: prodId,
      batchNumber: 'ISO-B1',
      expiryDate: '2028-12-31',
      quantityBaseUnits: 240,
      purchasePricePerBox: 70,
      netCostPerBox: 65,
      salePricePerBox: 92,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const seedRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(phA.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId: phA.snapshot.pharmacy.id,
            type: 'UPSERT_PRODUCT',
            payload: { product, initialBatch: batch },
            userId: phA.activeUserId,
            userName: 'Owner ISO A',
            clientTimestamp: new Date().toISOString(),
          },
        ],
      },
    });
    expect(seedRes.json().appliedIds).toHaveLength(1);

    // Pharmacy B attempts to overwrite Pharmacy A's product via colliding ID
    const attackRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(phB.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId: phB.snapshot.pharmacy.id,
            type: 'UPSERT_PRODUCT',
            payload: {
              product: { ...product, pharmacyId: phB.snapshot.pharmacy.id, name: 'OVERWRITTEN BY B' },
            },
            userId: phB.activeUserId,
            userName: 'Owner ISO B',
            clientTimestamp: new Date().toISOString(),
          },
        ],
      },
    });
    expect(attackRes.json().appliedIds).toHaveLength(0);
    expect(attackRes.json().conflicts).toHaveLength(1);

    // Confirm Pharmacy A's product is untouched
    const pullA = await app.inject({ method: 'GET', url: '/api/sync/pull', headers: authHeader(phA.token) });
    expect(pullA.json().snapshot.products.find((p: Product) => p.id === prodId).name).toBe('Panadol Extra');

    // Pharmacy B's audit logs do not contain Pharmacy A's entries
    const logsB = await app.inject({ method: 'GET', url: '/api/audit-logs', headers: authHeader(phB.token) });
    expect(logsB.json().logs.every((l: any) => l.pharmacyId === phB.snapshot.pharmacy.id)).toBe(true);
  });

  it('preserves offline multi-shift actor attribution via actorProof, recomputes COGS, enforces audit immutability & keeps deactivated history', async () => {
    const ph = await registerPharmacy('01040000001', 'Owner Shift', '7391');
    const pharmacyId = ph.snapshot.pharmacy.id;

    const staff1 = await createAndActivateMember({
      ownerToken: ph.token,
      phone: '01040000001',
      name: 'Staff One',
      username: 'staff_one',
      role: 'STAFF',
      pinCode: '5824',
    });
    const staff2 = await createAndActivateMember({
      ownerToken: ph.token,
      phone: '01040000001',
      name: 'Staff Two',
      username: 'staff_two',
      role: 'STAFF',
      pinCode: '6935',
    });

    // Derive shift proofKeys offline (exactly as PWA does on PIN unlock)
    const staff1Proof = verifyPinAgainstVerifier('5824', staff1.member.pinVerifier).proofKey!;
    const staff2Proof = verifyPinAgainstVerifier('6935', staff2.member.pinVerifier).proofKey!;

    const prodId = `prod-${randomUUID()}`;
    const batchId = `batch-${randomUUID()}`;
    const product: Product = {
      id: prodId,
      pharmacyId,
      name: 'Augmentin 1g',
      activeIngredient: 'Amoxicillin',
      manufacturer: 'GSK',
      category: 'Antibiotic',
      barcode: '6221044223107',
      stripsPerBox: 2,
      piecesPerStrip: 7,
      allowStripSale: true,
      allowPieceSale: false,
      defaultBoxSalePrice: 100,
      reorderLevelBoxes: 2,
      updatedAt: new Date().toISOString(),
    };
    const batch: Batch = {
      id: batchId,
      pharmacyId,
      productId: prodId,
      batchNumber: 'SH-B1',
      expiryDate: '2028-06-30',
      quantityBaseUnits: 140, // 10 boxes
      purchasePricePerBox: 70,
      netCostPerBox: 60, // True server-side net cost
      salePricePerBox: 100,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(ph.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId,
            type: 'UPSERT_PRODUCT',
            payload: { product, initialBatch: batch },
            userId: ph.activeUserId,
            userName: 'Owner Shift',
            clientTimestamp: '2026-12-18T08:00:00.000Z',
          },
          // Price change to trigger PRICE_CHANGED before/after log
          {
            id: randomUUID(),
            pharmacyId,
            type: 'UPSERT_PRODUCT',
            payload: { product: { ...product, defaultBoxSalePrice: 110 } },
            userId: ph.activeUserId,
            userName: 'Owner Shift',
            clientTimestamp: '2026-12-18T08:05:00.000Z',
          },
        ],
      },
    });

    // Staff 1 offline sale (Cash 40 + InstaPay 60) with tampered client COGS=0
    const sale1Id = `sale-${randomUUID()}`;
    const sale1: SaleInvoice = {
      id: sale1Id,
      pharmacyId,
      receiptNumber: 'S-2001',
      status: 'COMPLETED',
      items: [
        {
          id: randomUUID(),
          productId: prodId,
          productName: product.name,
          unitType: 'BOX',
          unitQuantity: 1,
          deductedBaseUnits: 14,
          unitPrice: 100,
          unitNetCost: 0,
          discountAmount: 0,
          lineTotal: 100,
          lineProfit: 100,
          allocations: [
            { batchId, batchNumber: 'SH-B1', expiryDate: '2028-06-30', deductedBaseUnits: 14, salePricePerBox: 100, netCostPerBox: 0 },
          ],
        },
      ],
      subtotal: 100,
      discountTotal: 0,
      totalAmount: 100,
      totalCogs: 0, // Tampered -> server must recompute to 60!
      netProfit: 100, // Tampered -> server must recompute to 40!
      payments: [
        { method: 'CASH', amount: 40 },
        { method: 'INSTAPAY', amount: 60 },
      ],
      createdByUserId: ph.activeUserId, // Wrong client claim -> server must force Staff 1!
      createdByUserName: 'Wrong Owner Claim',
      createdAt: '2026-12-18T09:00:00.000Z',
    };
    const op1Base = {
      id: randomUUID(),
      pharmacyId,
      type: 'CREATE_SALE' as const,
      payload: { sale: sale1 },
      userId: staff1.member.id,
      userName: staff1.member.name,
      clientTimestamp: '2026-12-18T09:00:00.000Z',
    };

    // Staff 2 offline sale (Vodafone Cash / WALLET 100)
    const sale2Id = `sale-${randomUUID()}`;
    const sale2: SaleInvoice = {
      ...sale1,
      id: sale2Id,
      receiptNumber: 'S-2002',
      payments: [{ method: 'WALLET', amount: 100 }],
      createdByUserId: staff2.member.id,
      createdByUserName: staff2.member.name,
      createdAt: '2026-12-18T09:30:00.000Z',
    };
    const op2Base = {
      id: randomUUID(),
      pharmacyId,
      type: 'CREATE_SALE' as const,
      payload: { sale: sale2 },
      userId: staff2.member.id,
      userName: staff2.member.name,
      clientTimestamp: '2026-12-18T09:30:00.000Z',
    };

    // Forged operation claiming to be Staff 2 with invalid actorProof
    const forgedOp = {
      id: randomUUID(),
      pharmacyId,
      type: 'CREATE_SALE' as const,
      payload: { sale: { ...sale2, id: randomUUID(), receiptNumber: 'S-FAKE' } },
      userId: staff2.member.id,
      userName: staff2.member.name,
      clientTimestamp: '2026-12-18T09:45:00.000Z',
      actorProof: 'deadbeef',
    };

    // Owner pushes all 3 queued ops from shared terminal
    const pushRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(ph.token),
      payload: {
        operations: [
          { ...op1Base, actorProof: signSyncOperationActorProof(staff1Proof, op1Base) },
          { ...op2Base, actorProof: signSyncOperationActorProof(staff2Proof, op2Base) },
          forgedOp,
        ],
      },
    });
    expect(pushRes.statusCode).toBe(200);
    expect(pushRes.json().appliedIds).toHaveLength(2);
    expect(pushRes.json().conflicts).toHaveLength(1);

    // Owner verifies PRICE_CHANGED before/after log exists
    const priceAudit = await app.inject({
      method: 'GET',
      url: '/api/audit-logs?action=PRICE_CHANGED',
      headers: authHeader(ph.token),
    });
    expect(priceAudit.json().logs.length).toBeGreaterThanOrEqual(1);
    expect(priceAudit.json().logs[0].before.defaultBoxSalePrice).toBe(100);
    expect(priceAudit.json().logs[0].after.defaultBoxSalePrice).toBe(110);

    // Paginated audit logs (limit=2, offset=0 then offset=2) return disjoint slices with accurate total/hasMore
    const page1 = (
      await app.inject({
        method: 'GET',
        url: '/api/audit-logs?limit=2&offset=0',
        headers: authHeader(ph.token),
      })
    ).json();
    expect(page1.logs).toHaveLength(2);
    expect(page1.total).toBeGreaterThan(4);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);

    const page2 = (
      await app.inject({
        method: 'GET',
        url: '/api/audit-logs?limit=2&offset=2',
        headers: authHeader(ph.token),
      })
    ).json();
    expect(page2.logs).toHaveLength(2);
    expect(page2.total).toBe(page1.total);
    expect(page2.nextOffset).toBe(4);
    const p1Ids = new Set(page1.logs.map((l: any) => l.id));
    expect(page2.logs.every((l: any) => !p1Ids.has(l.id))).toBe(true);

    // Category filter returns only TEAM entries
    const teamPage = (
      await app.inject({
        method: 'GET',
        url: '/api/audit-logs?category=TEAM&limit=40&offset=0',
        headers: authHeader(ph.token),
      })
    ).json();
    expect(teamPage.logs.length).toBeGreaterThanOrEqual(1);
    expect(
      teamPage.logs.every(
        (l: any) =>
          l.action.startsWith('USER_') ||
          ['ROLES_MIGRATED', 'OPERATION_REJECTED', 'BACKUP_RESTORED'].includes(l.action)
      )
    ).toBe(true);

    // Date & hour range filter (from/to) isolates only matching timestamps
    const inRange = (
      await app.inject({
        method: 'GET',
        url: `/api/audit-logs?from=${encodeURIComponent('2026-12-18T08:00:00.000Z')}&to=${encodeURIComponent('2026-12-18T08:10:00.000Z')}`,
        headers: authHeader(ph.token),
      })
    ).json();
    expect(inRange.total).toBeGreaterThanOrEqual(1);
    expect(
      inRange.logs.every(
        (l: any) =>
          l.createdAt >= '2026-12-18T08:00:00.000Z' && l.createdAt <= '2026-12-18T08:10:00.000Z'
      )
    ).toBe(true);

    const emptyFuture = (
      await app.inject({
        method: 'GET',
        url: `/api/audit-logs?from=${encodeURIComponent('2030-01-01T00:00:00.000Z')}`,
        headers: authHeader(ph.token),
      })
    ).json();
    expect(emptyFuture.total).toBe(0);
    expect(emptyFuture.logs).toHaveLength(0);

    // Staff 1 sees ONLY their own sale with profit redacted on /api/sync/pull
    const pullStaff1 = await app.inject({
      method: 'GET',
      url: '/api/sync/pull',
      headers: authHeader(staff1.token),
    });
    expect(pullStaff1.json().snapshot.sales.map((s: SaleInvoice) => s.id)).toEqual([sale1Id]);
    expect(pullStaff1.json().snapshot.sales[0].netProfit).toBe(0);
    expect(pullStaff1.json().snapshot.sales[0].totalCogs).toBe(0);

    // Suspend Staff 1 -> their active JWT is immediately rejected (403 USER_SUSPENDED)
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staff1.member.id}/status`,
        headers: authHeader(ph.token),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(200);
    const suspendedCall = await app.inject({
      method: 'GET',
      url: '/api/sync/pull',
      headers: authHeader(staff1.token),
    });
    expect(suspendedCall.statusCode).toBe(403);
    expect(suspendedCall.json().code).toBe('USER_SUSPENDED');

    // Archive (REMOVE) Staff 2 -> historical sales remain attributed accurately in accountability report!
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staff2.member.id}/status`,
        headers: authHeader(ph.token),
        payload: { status: 'REMOVED' },
      })).statusCode
    ).toBe(200);

    const report = (
      await app.inject({
        method: 'GET',
        url: '/api/reports/team-accountability',
        headers: authHeader(ph.token),
      })
    ).json();

    const s1Row = report.employees.find((e: any) => e.userId === staff1.member.id);
    expect(s1Row.status).toBe('SUSPENDED');
    expect(s1Row.completedSalesTotal).toBe(100);
    expect(s1Row.completedNetProfit).toBe(40); // Server-recomputed from netCostPerBox=60!
    expect(s1Row.paymentBreakdown).toEqual({ CASH: 40, INSTAPAY: 60, WALLET: 0, CARD: 0 });

    const s2Row = report.employees.find((e: any) => e.userId === staff2.member.id);
    expect(s2Row.status).toBe('REMOVED');
    expect(s2Row.completedSalesTotal).toBe(100);
    expect(s2Row.completedNetProfit).toBe(40);
    expect(s2Row.paymentBreakdown).toEqual({ CASH: 0, INSTAPAY: 0, WALLET: 100, CARD: 0 });

    // Owner returns Staff 2's sale -> original createdByUserId preserved, statusChangedByUserId recorded
    const returnRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(ph.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId,
            type: 'RETURN_SALE',
            payload: { originalSaleId: sale2Id },
            userId: ph.activeUserId,
            userName: 'Owner Shift',
            clientTimestamp: '2026-12-18T10:00:00.000Z',
          },
        ],
      },
    });
    expect(returnRes.json().appliedIds).toHaveLength(1);
    const pullOwner = await app.inject({ method: 'GET', url: '/api/sync/pull', headers: authHeader(ph.token) });
    const returnedSale = pullOwner.json().snapshot.sales.find((s: SaleInvoice) => s.id === sale2Id);
    expect(returnedSale.status).toBe('RETURNED');
    expect(returnedSale.createdByUserId).toBe(staff2.member.id);
    expect(returnedSale.statusChangedByUserId).toBe(ph.activeUserId);

    // Direct SQL mutation/deletion on audit_logs is blocked by DB immutability trigger
    const sampleAudit = await testPool.query(
      `SELECT id FROM audit_logs WHERE pharmacy_id = $1 LIMIT 1`,
      [pharmacyId]
    );
    const auditId = sampleAudit.rows[0].id;
    await expect(
      testPool.query(`UPDATE audit_logs SET data = '{}'::jsonb WHERE id = $1`, [auditId])
    ).rejects.toThrow(/immutable/i);
    await expect(testPool.query(`DELETE FROM audit_logs WHERE id = $1`, [auditId])).rejects.toThrow(
      /immutable/i
    );

    // Backup restore by Owner preserves pre-existing audit logs and appends BACKUP_RESTORED
    const preRestoreCount = Number(
      (await testPool.query(`SELECT COUNT(*)::int AS c FROM audit_logs WHERE pharmacy_id = $1`, [pharmacyId]))
        .rows[0].c
    );
    const restoreRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: authHeader(ph.token),
      payload: { snapshot: { ...pullOwner.json().snapshot, auditLogs: [] } },
    });
    expect(restoreRes.statusCode).toBe(200);
    const postRestoreCount = Number(
      (await testPool.query(`SELECT COUNT(*)::int AS c FROM audit_logs WHERE pharmacy_id = $1`, [pharmacyId]))
        .rows[0].c
    );
    expect(postRestoreCount).toBe(preRestoreCount + 1);
  });

  it('rejects invalid non-Egyptian mobile numbers and allows +20 format to login to 010 pharmacy', async () => {
    // Invalid Egyptian prefix rejected on register
    const badReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        pharmacyName: 'Bad Phone Pharmacy',
        ownerName: 'Owner',
        phone: '+201912345678',
        password: 'strong-password-1',
        preloadEgyptianCatalog: false,
      },
    });
    expect(badReg.statusCode).toBe(400);

    const ph = await registerPharmacy('01050000001', 'Owner Phone', '7391');

    // Login using +20 international format matches stored 010... pharmacy
    const intlLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '+201050000001'.replace('0000001', '000001').length === 13 ? '+20105000001' : '+201050000001',
        password: 'strong-password-1',
      },
    });
    expect(intlLogin.statusCode).toBe(200);

    const zeroTwentyLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '0201050000001',
        password: 'strong-password-1',
      },
    });
    expect(zeroTwentyLogin.statusCode).toBe(200);

    const nationalLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '1050000001',
        password: 'strong-password-1',
      },
    });
    expect(nationalLogin.statusCode).toBe(200);

    // Invalid phone rejected on team member creation
    const badMember = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Bad Phone Staff',
        phone: '+205512345678',
        role: 'STAFF',
        generateInvite: true,
      },
    });
    expect(badMember.statusCode).toBe(400);

    // Valid member phone stored normalized in E.164 (+201...)
    const goodMember = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Good Phone Staff',
        phone: '01234567890',
        role: 'STAFF',
        generateInvite: true,
      },
    });
    expect(goodMember.statusCode).toBe(201);
    expect(goodMember.json().member.phone).toBe('+201234567890');

    // Member phone with 020 prefix normalized cleanly to E.164 (+201...)
    const good020Member = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Good 020 Phone Staff',
        phone: '0201198765432',
        role: 'STAFF',
        generateInvite: true,
      },
    });
    expect(good020Member.statusCode).toBe(201);
    expect(good020Member.json().member.phone).toBe('+201198765432');
  });

  it('safely migrates legacy OWNER/PHARMACIST/ASSISTANT rows, removes plaintext PINs, keeps users unlocked, and logs ROLES_MIGRATED', async () => {
    const legacyPhId = `ph-legacy-${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    await testPool.query(
      `INSERT INTO pharmacies (id, name, phone, address, is_demo, password_hash, rbac_migrated_at, created_at)
       VALUES ($1, 'Legacy Pharmacy', '01099999999', 'Cairo', FALSE, $2, NULL, NOW())`,
      [legacyPhId, hashPassword('legacy123')]
    );
    await testPool.query(
      `INSERT INTO app_users (id, pharmacy_id, data) VALUES
         ($1, $4, $5::jsonb),
         ($2, $4, $6::jsonb),
         ($3, $4, $7::jsonb)`,
      [
        `${legacyPhId}-owner`,
        `${legacyPhId}-pharm`,
        `${legacyPhId}-asst`,
        legacyPhId,
        JSON.stringify({ id: `${legacyPhId}-owner`, pharmacyId: legacyPhId, name: 'Legacy Owner', username: 'owner', role: 'OWNER', pinCode: '1111', active: true, createdAt: now }),
        JSON.stringify({ id: `${legacyPhId}-pharm`, pharmacyId: legacyPhId, name: 'Legacy Pharm', username: 'pharm', role: 'PHARMACIST', pinCode: '2222', active: true, createdAt: now }),
        JSON.stringify({ id: `${legacyPhId}-asst`, pharmacyId: legacyPhId, name: 'Legacy Asst', username: 'asst', role: 'ASSISTANT', pinCode: '3333', active: true, createdAt: now }),
      ]
    );

    // Run idempotent migration twice
    await runMigrations(testPool);
    await runMigrations(testPool);

    const phRow = (await testPool.query(`SELECT owner_user_id, rbac_migrated_at FROM pharmacies WHERE id = $1`, [legacyPhId])).rows[0];
    expect(phRow.owner_user_id).toBe(`${legacyPhId}-owner`);
    expect(phRow.rbac_migrated_at).not.toBeNull();

    const users = (
      await testPool.query(`SELECT id, role, status, data FROM app_users WHERE pharmacy_id = $1`, [legacyPhId])
    ).rows;
    const ownerRow = users.find((u) => u.id === `${legacyPhId}-owner`)!;
    const pharmRow = users.find((u) => u.id === `${legacyPhId}-pharm`)!;
    const asstRow = users.find((u) => u.id === `${legacyPhId}-asst`)!;

    expect(ownerRow.role).toBe('OWNER');
    expect(ownerRow.data.pinCode).toBeUndefined();
    expect(ownerRow.data.pinSetupRequired).toBe(true);

    expect(pharmRow.role).toBe('STAFF');
    expect(pharmRow.data.legacyRole).toBe('PHARMACIST');
    expect(pharmRow.data.pinCode).toBeUndefined();
    expect(pharmRow.data.permissionOverrides.granted).toContain('PURCHASE_CREATE');
    expect(pharmRow.data.permissionOverrides.granted).toContain('INVENTORY_ADJUST');

    expect(asstRow.role).toBe('STAFF');
    expect(asstRow.data.legacyRole).toBe('ASSISTANT');
    expect(asstRow.data.pinCode).toBeUndefined();

    // Existing legacy users are NOT locked out — Owner logs in and switches to Pharmacist with legacy PIN
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { phone: '01099999999', password: 'legacy123' },
    });
    expect(loginRes.statusCode).toBe(200);
    const switchRes = await app.inject({
      method: 'POST',
      url: '/api/auth/switch-user',
      headers: authHeader(loginRes.json().token),
      payload: { userId: `${legacyPhId}-pharm`, pinCode: '2222' },
    });
    expect(switchRes.statusCode).toBe(200);

    // SYSTEM audit entry recorded once
    const migLogs = (
      await testPool.query(
        `SELECT data FROM audit_logs WHERE pharmacy_id = $1 AND data->>'action' = 'ROLES_MIGRATED'`,
        [legacyPhId]
      )
    ).rows;
    expect(migLogs).toHaveLength(1);
    expect(migLogs[0].data.actorType).toBe('SYSTEM');
  });

  it('enforces Owner-only permanent deletion, preserves historical sales, and respects multi-owner hierarchy', async () => {
    const phA = await registerPharmacy('01060000001', 'Primary Owner A', '7391');
    const phB = await registerPharmacy('01060000002', 'Primary Owner B', '8426');
    const pharmacyId = phA.snapshot.pharmacy.id;
    const primaryOwnerId = phA.activeUserId;

    const admin = await createAndActivateMember({
      ownerToken: phA.token,
      phone: '01060000001',
      name: 'Admin Del',
      username: 'admin_del',
      role: 'ADMIN',
      pinCode: '5193',
    });

    const staff = await createAndActivateMember({
      ownerToken: phA.token,
      phone: '01060000001',
      name: 'Staff Del',
      username: 'staff_del',
      role: 'STAFF',
      pinCode: '6284',
    });

    // Staff records a sale so we can verify accountability history survives hard deletion
    const prodId = `prod-del-${randomUUID()}`;
    const batchId = `batch-del-${randomUUID()}`;
    const product: Product = {
      id: prodId,
      pharmacyId,
      name: 'Cataflam 50mg',
      activeIngredient: 'Diclofenac',
      manufacturer: 'Novartis',
      category: 'Pain',
      barcode: '6221044999111',
      stripsPerBox: 2,
      piecesPerStrip: 10,
      allowStripSale: true,
      allowPieceSale: false,
      defaultBoxSalePrice: 80,
      reorderLevelBoxes: 2,
      updatedAt: new Date().toISOString(),
    };
    const batch: Batch = {
      id: batchId,
      pharmacyId,
      productId: prodId,
      batchNumber: 'DEL-B1',
      expiryDate: '2028-12-31',
      quantityBaseUnits: 100,
      purchasePricePerBox: 60,
      netCostPerBox: 55,
      salePricePerBox: 80,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(phA.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId,
            type: 'UPSERT_PRODUCT',
            payload: { product, initialBatch: batch },
            userId: primaryOwnerId,
            userName: 'Primary Owner A',
            clientTimestamp: '2026-12-18T08:00:00.000Z',
          },
        ],
      },
    });
    const staffSale: SaleInvoice = {
      id: `sale-del-${randomUUID()}`,
      pharmacyId,
      receiptNumber: 'S-DEL-1',
      status: 'COMPLETED',
      items: [
        {
          id: randomUUID(),
          productId: prodId,
          productName: product.name,
          unitType: 'BOX',
          unitQuantity: 1,
          deductedBaseUnits: 20,
          unitPrice: 80,
          unitNetCost: 55,
          discountAmount: 0,
          lineTotal: 80,
          lineProfit: 25,
          allocations: [
            { batchId, batchNumber: 'DEL-B1', expiryDate: '2028-12-31', deductedBaseUnits: 20, salePricePerBox: 80, netCostPerBox: 55 },
          ],
        },
      ],
      subtotal: 80,
      discountTotal: 0,
      totalAmount: 80,
      totalCogs: 55,
      netProfit: 25,
      payments: [{ method: 'CASH', amount: 80 }],
      createdByUserId: staff.member.id,
      createdByUserName: staff.member.name,
      createdAt: '2026-12-18T09:00:00.000Z',
    };
    const salePush = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: authHeader(staff.token),
      payload: {
        operations: [
          {
            id: randomUUID(),
            pharmacyId,
            type: 'CREATE_SALE',
            payload: { sale: staffSale },
            userId: staff.member.id,
            userName: staff.member.name,
            clientTimestamp: '2026-12-18T09:00:00.000Z',
          },
        ],
      },
    });
    expect(salePush.json().appliedIds).toHaveLength(1);

    // Staff cannot delete anyone
    expect(
      (await app.inject({
        method: 'DELETE',
        url: `/api/team/members/${admin.member.id}`,
        headers: authHeader(staff.token),
      })).statusCode
    ).toBe(403);

    // Admin CANNOT permanently delete or REMOVED staff, but can still temporarily SUSPEND/reactivate staff
    expect(
      (await app.inject({
        method: 'DELETE',
        url: `/api/team/members/${staff.member.id}`,
        headers: authHeader(admin.token),
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staff.member.id}/status`,
        headers: authHeader(admin.token),
        payload: { status: 'REMOVED' },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staff.member.id}/status`,
        headers: authHeader(admin.token),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(200);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${staff.member.id}/status`,
        headers: authHeader(admin.token),
        payload: { status: 'ACTIVE' },
      })).statusCode
    ).toBe(200);

    // Owner cannot delete self
    expect(
      (await app.inject({
        method: 'DELETE',
        url: `/api/team/members/${primaryOwnerId}`,
        headers: authHeader(phA.token),
      })).statusCode
    ).toBe(403);

    // Cross-tenant Owner cannot delete Pharmacy A's member
    expect(
      (await app.inject({
        method: 'DELETE',
        url: `/api/team/members/${staff.member.id}`,
        headers: authHeader(phB.token),
      })).statusCode
    ).toBe(404);

    // Primary Owner permanently deletes Staff and Admin
    const delStaffRes = await app.inject({
      method: 'DELETE',
      url: `/api/team/members/${staff.member.id}`,
      headers: authHeader(phA.token),
    });
    expect(delStaffRes.statusCode).toBe(200);
    expect(delStaffRes.json().deletedMemberId).toBe(staff.member.id);

    const delAdminRes = await app.inject({
      method: 'DELETE',
      url: `/api/team/members/${admin.member.id}`,
      headers: authHeader(phA.token),
    });
    expect(delAdminRes.statusCode).toBe(200);

    // Rows are removed from app_users
    const remainingRows = await testPool.query(
      `SELECT id FROM app_users WHERE pharmacy_id = $1 AND id = ANY($2::text[])`,
      [pharmacyId, [staff.member.id, admin.member.id]]
    );
    expect(remainingRows.rowCount).toBe(0);

    // Deleted member's JWT is rejected
    const deletedStaffCall = await app.inject({
      method: 'GET',
      url: '/api/sync/pull',
      headers: authHeader(staff.token),
    });
    expect(deletedStaffCall.statusCode).toBe(403);
    expect(deletedStaffCall.json().code).toBe('USER_SUSPENDED');

    // Audit logs record USER_DELETED
    const delLogs = (
      await app.inject({
        method: 'GET',
        url: '/api/audit-logs?action=USER_DELETED',
        headers: authHeader(phA.token),
      })
    ).json();
    expect(delLogs.logs.length).toBeGreaterThanOrEqual(2);

    // Historical sales remain intact in accountability report with isHistoricalOnly=true
    const report = (
      await app.inject({
        method: 'GET',
        url: '/api/reports/team-accountability',
        headers: authHeader(phA.token),
      })
    ).json();
    const deletedStaffRow = report.employees.find((e: any) => e.userId === staff.member.id);
    expect(deletedStaffRow).toBeDefined();
    expect(deletedStaffRow.isHistoricalOnly).toBe(true);
    expect(deletedStaffRow.completedSalesTotal).toBe(80);
    expect(deletedStaffRow.completedNetProfit).toBe(25);

    // Multi-Owner hierarchy: seed subordinate owner and nested owner directly in app_users
    const subOwnerId = `usr-sub-owner-${randomUUID().slice(0, 8)}`;
    const nestedOwnerId = `usr-nested-owner-${randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    await testPool.query(
      `INSERT INTO app_users (id, pharmacy_id, data, role, status, username, password_hash, session_version, updated_at)
       VALUES
         ($1, $3, $4::jsonb, 'OWNER', 'ACTIVE', 'sub_owner', $6, 1, NOW()),
         ($2, $3, $5::jsonb, 'OWNER', 'ACTIVE', 'nested_owner', $6, 1, NOW())`,
      [
        subOwnerId,
        nestedOwnerId,
        pharmacyId,
        JSON.stringify({
          id: subOwnerId,
          pharmacyId,
          name: 'Sub Owner',
          username: 'sub_owner',
          role: 'OWNER',
          status: 'ACTIVE',
          active: true,
          createdByUserId: primaryOwnerId,
          createdAt: nowIso,
        }),
        JSON.stringify({
          id: nestedOwnerId,
          pharmacyId,
          name: 'Nested Owner',
          username: 'nested_owner',
          role: 'OWNER',
          status: 'ACTIVE',
          active: true,
          createdByUserId: subOwnerId,
          createdAt: nowIso,
        }),
        hashPassword('sub-owner-pw-123'),
      ]
    );

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/team/members',
      headers: authHeader(phA.token),
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().primaryOwnerId).toBe(primaryOwnerId);

    const subLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '01060000001',
        username: 'sub_owner',
        password: 'sub-owner-pw-123',
      },
    });
    expect(subLogin.statusCode).toBe(200);
    const subToken = subLogin.json().token as string;

    // Subordinate owner CANNOT delete, suspend, or remove the Primary Owner
    expect(
      (await app.inject({
        method: 'DELETE',
        url: `/api/team/members/${primaryOwnerId}`,
        headers: authHeader(subToken),
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${primaryOwnerId}/status`,
        headers: authHeader(subToken),
        payload: { status: 'SUSPENDED' },
      })).statusCode
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${primaryOwnerId}/status`,
        headers: authHeader(subToken),
        payload: { status: 'REMOVED' },
      })).statusCode
    ).toBe(403);

    // POST /update and POST /delete aliases enforce identical RBAC (avoiding proxy 405 on PATCH/DELETE)
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${primaryOwnerId}/update`,
        headers: authHeader(subToken),
        payload: { name: 'Blocked Update' },
      })).statusCode
    ).toBe(403);
    const postUpdateSubRes = await app.inject({
      method: 'POST',
      url: `/api/team/members/${subOwnerId}/update`,
      headers: authHeader(subToken),
      payload: { name: 'Sub Owner Updated' },
    });
    expect(postUpdateSubRes.statusCode).toBe(200);
    expect(postUpdateSubRes.json().member.name).toBe('Sub Owner Updated');
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/team/members/${primaryOwnerId}/delete`,
        headers: authHeader(subToken),
        payload: {},
      })).statusCode
    ).toBe(403);

    // Subordinate owner CAN delete the nested owner underneath them via POST /delete alias
    const delNestedRes = await app.inject({
      method: 'POST',
      url: `/api/team/members/${nestedOwnerId}/delete`,
      headers: authHeader(subToken),
      payload: {},
    });
    expect(delNestedRes.statusCode).toBe(200);

    // Primary owner CAN permanently delete the subordinate owner
    const delSubRes = await app.inject({
      method: 'DELETE',
      url: `/api/team/members/${subOwnerId}`,
      headers: authHeader(phA.token),
    });
    expect(delSubRes.statusCode).toBe(200);

    const ownersCheck = await testPool.query(
      `SELECT id, role, status FROM app_users WHERE pharmacy_id = $1 AND role = 'OWNER'`,
      [pharmacyId]
    );
    expect(ownersCheck.rows).toHaveLength(1);
    expect(ownersCheck.rows[0].id).toBe(primaryOwnerId);
    expect(ownersCheck.rows[0].status).toBe('ACTIVE');

    const delLogsAfter = (
      await app.inject({
        method: 'GET',
        url: '/api/audit-logs?action=USER_DELETED',
        headers: authHeader(phA.token),
      })
    ).json();
    expect(delLogsAfter.total).toBe(4);
  });

  it('supports member login via pharmacy phone + member mobile + PIN (no password), PIN-only invite activation, uniqueness, lockout, and suspension', async () => {
    const ph = await registerPharmacy('01070000001', 'Owner PIN Flow', '7391');

    // Owner creates staff directly with phone + PIN (no username, no password, no invite)
    const createDirect = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Direct Pin Staff',
        phone: '01144556677',
        role: 'STAFF',
        initialPinCode: '7391',
        generateInvite: false,
      },
    });
    expect(createDirect.statusCode).toBe(201);
    const directStaffId = createDirect.json().member.id as string;
    expect(createDirect.json().member.phone).toBe('+201144556677');
    expect(createDirect.json().member.pinSetupRequired).toBe(false);

    // Duplicate phone inside the same pharmacy is rejected
    const dupPhone = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Duplicate Phone Staff',
        phone: '+201144556677',
        role: 'STAFF',
        initialPinCode: '8426',
        generateInvite: false,
      },
    });
    expect(dupPhone.statusCode).toBe(400);

    // Staff logs in with local, +20, and 020 memberPhone + PIN (no password)
    for (const memberPhone of ['01144556677', '+201144556677', '0201144556677']) {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          phone: '01070000001',
          memberPhone,
          pinCode: '7391',
        },
      });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.json().sessionMode).toBe('PERSONAL');
      expect(loginRes.json().activeUserId).toBe(directStaffId);
    }

    // Wrong PIN returns 401; 5th consecutive wrong attempt triggers 429 PIN_LOCKED
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const wrongRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          phone: '01070000001',
          memberPhone: '01144556677',
          pinCode: '9513',
        },
      });
      expect(wrongRes.statusCode).toBe(401);
    }
    const lockRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '01070000001',
        memberPhone: '01144556677',
        pinCode: '9513',
      },
    });
    expect(lockRes.statusCode).toBe(429);
    expect(lockRes.json().code).toBe('PIN_LOCKED');

    // Second staff activates invite with PIN only (no password), logs in, then gets suspended
    const createInvited = await app.inject({
      method: 'POST',
      url: '/api/team/members',
      headers: authHeader(ph.token),
      payload: {
        name: 'Invited Pin Staff',
        phone: '01299887766',
        role: 'STAFF',
        generateInvite: true,
      },
    });
    expect(createInvited.statusCode).toBe(201);
    const inviteCode = createInvited.json().inviteCode as string;
    const invitedStaffId = createInvited.json().member.id as string;

    const actPinOnly = await app.inject({
      method: 'POST',
      url: '/api/auth/activate-invite',
      payload: {
        phone: '01070000001',
        inviteCode,
        pinCode: '4826',
      },
    });
    expect(actPinOnly.statusCode).toBe(200);
    expect(actPinOnly.json().activeUserId).toBe(invitedStaffId);

    const invitedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '01070000001',
        memberPhone: '01299887766',
        pinCode: '4826',
      },
    });
    expect(invitedLogin.statusCode).toBe(200);
    expect(invitedLogin.json().sessionMode).toBe('PERSONAL');

    // Suspended staff trying to login with memberPhone + PIN returns 403 USER_SUSPENDED
    const suspendRes = await app.inject({
      method: 'POST',
      url: `/api/team/members/${invitedStaffId}/status`,
      headers: authHeader(ph.token),
      payload: { status: 'SUSPENDED' },
    });
    expect(suspendRes.statusCode).toBe(200);

    const suspendedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        phone: '01070000001',
        memberPhone: '01299887766',
        pinCode: '4826',
      },
    });
    expect(suspendedLogin.statusCode).toBe(403);
    expect(suspendedLogin.json().code).toBe('USER_SUSPENDED');
  });
});
