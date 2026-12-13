import { randomUUID } from 'node:crypto';
import {
  buildCatalogProductsForPharmacy,
  buildDemoPharmacyDataset,
  type AppUser,
  type PharmacyProfile,
  type Supplier,
} from '@pharma/shared-domain';
import type { IPharmacyRepository, PharmacySnapshot } from '../../domain/repositories/IPharmacyRepository.js';
import { hashPassword, verifyPassword } from '../../infrastructure/security/passwordHasher.js';

export class AuthUseCases {
  constructor(private readonly repo: IPharmacyRepository) {}

  async registerPharmacy(input: {
    pharmacyName: string;
    ownerName: string;
    phone: string;
    address?: string;
    password: string;
    preloadEgyptianCatalog: boolean;
  }): Promise<PharmacySnapshot> {
    const cleanPhone = input.phone.trim();
    const existing = await this.repo.findPharmacyByPhone(cleanPhone);
    if (existing) {
      throw new Error('رقم الهاتف مسجل بالفعل لصيدلية أخرى. يمكنك تسجيل الدخول مباشرة.');
    }

    const pharmacyId = `ph-${randomUUID()}`;
    const nowIso = new Date().toISOString();

    const pharmacy: PharmacyProfile = {
      id: pharmacyId,
      name: input.pharmacyName.trim(),
      phone: cleanPhone,
      address: (input.address ?? '').trim() || 'مصر',
      isDemo: false,
      createdAt: nowIso,
    };

    const ownerUser: AppUser = {
      id: `${pharmacyId}-owner`,
      pharmacyId,
      name: input.ownerName.trim(),
      username: 'owner',
      role: 'OWNER',
      pinCode: '1111',
      active: true,
      createdAt: nowIso,
    };

    const defaultSuppliers: Supplier[] = [
      {
        id: `${pharmacyId}-sup-ibnsina`,
        pharmacyId,
        name: 'ابن سينا فارما (Ibnsina)',
        representativeName: 'مندوب المبيعات',
        phone: '16017',
        whatsapp: '',
        paymentTermsDays: 15,
        balanceDue: 0,
        updatedAt: nowIso,
      },
      {
        id: `${pharmacyId}-sup-ucp`,
        pharmacyId,
        name: 'المتحدة للصيادلة (UCP)',
        representativeName: 'مندوب المبيعات',
        phone: '16789',
        whatsapp: '',
        paymentTermsDays: 30,
        balanceDue: 0,
        updatedAt: nowIso,
      },
    ];

    const products = input.preloadEgyptianCatalog
      ? buildCatalogProductsForPharmacy(pharmacyId, nowIso)
      : [];

    await this.repo.createPharmacyWithSnapshot({
      pharmacy,
      passwordHash: hashPassword(input.password),
      users: [ownerUser],
      suppliers: defaultSuppliers,
      products,
      batches: [],
      purchases: [],
      sales: [],
      auditLogs: [
        {
          id: `${pharmacyId}-aud-init`,
          pharmacyId,
          action: 'USER_UPDATED',
          entityType: 'Pharmacy',
          entityId: pharmacyId,
          summary: `إنشاء حساب "${pharmacy.name}"${input.preloadEgyptianCatalog ? ' مع تحميل دليل الأدوية المصرية الأساسي' : ''}`,
          userId: ownerUser.id,
          userName: ownerUser.name,
          createdAt: nowIso,
        },
      ],
    });

    return this.repo.getPharmacySnapshot(pharmacyId);
  }

  async loginPharmacy(input: { phone: string; password: string }): Promise<PharmacySnapshot> {
    const found = await this.repo.findPharmacyByPhone(input.phone.trim());
    if (!found || !verifyPassword(input.password, found.passwordHash)) {
      throw new Error('رقم الهاتف أو كلمة المرور غير صحيحة.');
    }
    return this.repo.getPharmacySnapshot(found.pharmacy.id);
  }

  /**
   * Creates an isolated cloud-synced Demo Pharmacy session for each prospective client testing the link!
   */
  async startDemoSession(existingDemoId?: string): Promise<PharmacySnapshot> {
    if (existingDemoId) {
      const existing = await this.repo.findPharmacyById(existingDemoId);
      if (existing) {
        return this.repo.getPharmacySnapshot(existingDemoId);
      }
    }

    const demoId = `demo-${randomUUID().slice(0, 8)}`;
    const dataset = buildDemoPharmacyDataset(demoId, new Date());
    // Unique phone key per demo instance
    dataset.pharmacy.phone = `DEMO-${demoId}`;

    await this.repo.createPharmacyWithSnapshot({
      pharmacy: dataset.pharmacy,
      passwordHash: hashPassword('demo1234'),
      users: dataset.users,
      suppliers: dataset.suppliers,
      products: dataset.products,
      batches: dataset.batches,
      purchases: dataset.purchases,
      sales: dataset.sales,
      auditLogs: dataset.auditLogs,
    });

    return this.repo.getPharmacySnapshot(demoId);
  }
}
