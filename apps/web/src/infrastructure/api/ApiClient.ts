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
  serverTimestamp?: string;
}

const API_BASE = import.meta.env.VITE_API_BASE ?? '';

export class ApiClient {
  private static getToken(): string | null {
    return localStorage.getItem('pharma_jwt_token');
  }

  static setToken(token: string | null) {
    if (token) {
      localStorage.setItem('pharma_jwt_token', token);
    } else {
      localStorage.removeItem('pharma_jwt_token');
    }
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
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) ?? {}),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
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
    serverTimestamp: string;
  }> {
    return this.request('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ operations }),
    });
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
}
