import { SyncOperationSchema, type AppUser, type SyncOperation } from '@pharma/shared-domain';
import type {
  IPharmacyRepository,
  PharmacySnapshot,
  SyncAuthContext,
  SyncBatchResult,
} from '../../domain/repositories/IPharmacyRepository.js';
import { scopeSnapshotForViewer } from '../services/SnapshotScoper.js';

export class SyncUseCases {
  constructor(private readonly repo: IPharmacyRepository) {}

  async pushOperations(
    pharmacyId: string,
    rawOps: unknown[],
    syncAuth: SyncAuthContext
  ): Promise<SyncBatchResult> {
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

    return this.repo.applySyncOperations(pharmacyId, validatedOps, syncAuth);
  }

  async pullSnapshot(
    pharmacyId: string,
    viewer: AppUser,
    sessionMode: 'TERMINAL' | 'PERSONAL'
  ): Promise<PharmacySnapshot> {
    const full = await this.repo.getPharmacySnapshot(pharmacyId);
    return scopeSnapshotForViewer(full, viewer, sessionMode);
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
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>,
    actor: AppUser
  ): Promise<PharmacySnapshot> {
    await this.repo.replacePharmacySnapshot(pharmacyId, snapshot, actor);
    return this.repo.getPharmacySnapshot(pharmacyId);
  }
}
