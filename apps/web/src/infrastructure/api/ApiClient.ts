import type {
  AppUser,
  AuditLogEntry,
  Batch,
  PharmacyProfile,
  Product,
  PurchaseInvoice,
  SaleInvoice,
  StockAdjustment,
  Supplier,
  SyncOperation,
} from '@pharma/shared-domain';

export interface CloudSnapshot {
  pharmacy: PharmacyProfile;
  users: AppUser[];
  suppliers: Supplier[];
  products: Product[];
  batches: Batch[];
  purchases: PurchaseInvoice[];
  sales: SaleInvoice[];
  adjustments: StockAdjustment[];
  auditLogs: AuditLogEntry[];
  syncRevision?: number;
  serverTimestamp?: string;
}

export interface SyncStreamEvent {
  type: 'SYNC_INIT' | 'SYNC_UPDATED';
  pharmacyId: string;
  syncRevision: number;
  serverTimestamp: string;
  sourceDeviceId?: string;
}

const API_BASE = import.meta.env.VITE_API_BASE ?? '';

export class ApiClient {
  private static getToken(): string | null {
    return localStorage.getItem('pharma_jwt_token');
  }

  static hasToken(): boolean {
    return Boolean(this.getToken());
  }

  static setToken(token: string | null) {
    if (token) {
      localStorage.setItem('pharma_jwt_token', token);
    } else {
      localStorage.removeItem('pharma_jwt_token');
    }
  }

  /**
   * Unique identifier per browser tab/session so multi-tab & multi-device updates sync cleanly.
   */
  static getDeviceId(): string {
    const existing = sessionStorage.getItem('pharma_device_session_id');
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `dev-${crypto.randomUUID()}`
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('pharma_device_session_id', generated);
    return generated;
  }

  static isSimulatedOffline(): boolean {
    return localStorage.getItem('pharma_simulate_offline') === 'true';
  }

  static setSimulatedOffline(val: boolean) {
    localStorage.setItem('pharma_simulate_offline', val ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('pharma-network-toggle'));
  }

  static isEffectivelyOnline(): boolean {
    return navigator.onLine && !this.isSimulatedOffline();
  }

  private static async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    if (!this.isEffectivelyOnline()) {
      throw new Error('OFFLINE_MODE');
    }

    const token = this.getToken();
    const headers: Record<string, string> = {
      ...((options.headers as Record<string, string>) ?? {}),
    };
    if (options.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      cache: 'no-store',
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error ?? `HTTP Error ${res.status}`);
    }
    return data as T;
  }

  static async startDemoSession(existingDemoId?: string): Promise<{ token: string; snapshot: CloudSnapshot }> {
    return this.request('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ existingDemoId }),
    });
  }

  static async registerPharmacy(payload: {
    pharmacyName: string;
    ownerName: string;
    phone: string;
    address: string;
    password: string;
    preloadEgyptianCatalog: boolean;
  }): Promise<{ token: string; snapshot: CloudSnapshot }> {
    return this.request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async loginPharmacy(payload: {
    phone: string;
    password: string;
  }): Promise<{ token: string; snapshot: CloudSnapshot }> {
    return this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async pushSyncOperations(operations: SyncOperation[]): Promise<{
    appliedIds: string[];
    skippedDuplicateIds: string[];
    conflicts: { operationId: string; reason: string }[];
    syncRevision: number;
    serverTimestamp: string;
  }> {
    return this.request('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({
        operations,
        deviceId: this.getDeviceId(),
      }),
    });
  }

  static async getSyncStatus(): Promise<{ syncRevision: number; serverTimestamp: string }> {
    return this.request('/api/sync/status', { method: 'GET' });
  }

  static async pullSnapshot(): Promise<{ snapshot: CloudSnapshot }> {
    return this.request('/api/sync/pull', { method: 'GET' });
  }

  static async restoreCloudBackup(snapshot: CloudSnapshot): Promise<{ snapshot: CloudSnapshot }> {
    return this.request('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify({ snapshot }),
    });
  }

  /**
   * Opens an authenticated Server-Sent Events (SSE) stream using Authorization header
   * (so JWT tokens are never leaked in URL query strings).
   */
  static async connectSyncEventsStream(params: {
    signal: AbortSignal;
    onEvent: (event: SyncStreamEvent) => void;
  }): Promise<void> {
    if (!this.isEffectivelyOnline()) {
      throw new Error('OFFLINE_MODE');
    }
    const token = this.getToken();
    if (!token) {
      return;
    }

    const res = await fetch(`${API_BASE}/api/sync/events`, {
      method: 'GET',
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(`SSE stream failed with status ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (!params.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundaryIdx = buffer.indexOf('\n\n');
        while (boundaryIdx !== -1) {
          const rawBlock = buffer.slice(0, boundaryIdx);
          buffer = buffer.slice(boundaryIdx + 2);
          boundaryIdx = buffer.indexOf('\n\n');

          for (const line of rawBlock.split('\n')) {
            const trimmed = line.trim();
            if (trimmed.startsWith('data:')) {
              const jsonText = trimmed.slice(5).trim();
              if (!jsonText) continue;
              try {
                const parsed = JSON.parse(jsonText) as SyncStreamEvent;
                params.onEvent(parsed);
              } catch {
                // Ignore malformed frame
              }
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
