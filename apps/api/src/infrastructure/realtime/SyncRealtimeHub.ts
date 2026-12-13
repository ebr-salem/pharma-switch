export interface SyncRealtimeEvent {
  type: 'SYNC_UPDATED';
  pharmacyId: string;
  syncRevision: number;
  serverTimestamp: string;
  sourceDeviceId?: string;
}

type SyncListener = (event: SyncRealtimeEvent) => void;

const MAX_LISTENERS_PER_PHARMACY = 30;

/**
 * Lightweight In-Memory Pub/Sub Hub for Multi-Device Real-Time Sync (SSE).
 * Isolates events strictly by authenticated pharmacyId and enforces per-tenant connection caps.
 */
export class SyncRealtimeHub {
  private readonly listenersByPharmacy = new Map<string, Set<SyncListener>>();

  subscribe(pharmacyId: string, listener: SyncListener): () => void {
    let set = this.listenersByPharmacy.get(pharmacyId);
    if (!set) {
      set = new Set<SyncListener>();
      this.listenersByPharmacy.set(pharmacyId, set);
    }

    // Evict oldest listener if a single pharmacy exceeds the max concurrent stream cap
    if (set.size >= MAX_LISTENERS_PER_PHARMACY) {
      const oldest = set.values().next().value;
      if (oldest) {
        set.delete(oldest);
      }
    }

    set.add(listener);

    return () => {
      const currentSet = this.listenersByPharmacy.get(pharmacyId);
      if (!currentSet) return;
      currentSet.delete(listener);
      if (currentSet.size === 0) {
        this.listenersByPharmacy.delete(pharmacyId);
      }
    };
  }

  publish(event: SyncRealtimeEvent): void {
    const set = this.listenersByPharmacy.get(event.pharmacyId);
    if (!set || set.size === 0) return;
    for (const listener of set) {
      try {
        listener(event);
      } catch {
        // Never allow a broken stream callback to interrupt other connected devices
      }
    }
  }
}
