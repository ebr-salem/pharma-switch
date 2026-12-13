import { SyncOperationSchema, type SyncOperation } from '@pharma/shared-domain';
import type {
  IPharmacyRepository,
  PharmacySnapshot,
  SyncBatchResult,
} from '../../domain/repositories/IPharmacyRepository.js';

export class SyncUseCases {
  constructor(private readonly repo: IPharmacyRepository) {}

  async pushOperations(pharmacyId: string, rawOps: unknown[]): Promise<SyncBatchResult> {
    const validatedOps: SyncOperation[] = [];
    for (const raw of rawOps) {
      const parsed = SyncOperationSchema.parse(raw);
      if (parsed.pharmacyId !== pharmacyId) {
        throw new Error('عدم تطابق معرّف الصيدلية في عمليات المزامنة.');
      }
      validatedOps.push({
        ...parsed,
        status: 'PENDING',
        retryCount: 0,
      });
    }

    // Sort chronologically by clientTimestamp to preserve causal ordering
    validatedOps.sort((a, b) => a.clientTimestamp.localeCompare(b.clientTimestamp));

    return this.repo.applySyncOperations(pharmacyId, validatedOps);
  }

  async pullSnapshot(pharmacyId: string): Promise<PharmacySnapshot> {
    return this.repo.getPharmacySnapshot(pharmacyId);
  }

  async getSyncStatus(pharmacyId: string): Promise<{ syncRevision: number; serverTimestamp: string }> {
    const syncRevision = await this.repo.getSyncRevision(pharmacyId);
    return {
      syncRevision,
      serverTimestamp: new Date().toISOString(),
    };
  }

  async restoreBackup(
    pharmacyId: string,
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>
  ): Promise<PharmacySnapshot> {
    await this.repo.replacePharmacySnapshot(pharmacyId, snapshot);
    return this.repo.getPharmacySnapshot(pharmacyId);
  }
}
