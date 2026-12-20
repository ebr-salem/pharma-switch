import type {
  AppUser,
  AuditLogEntry,
  Batch,
  CentralCatalogItem,
  PermissionOverrides,
  PharmacyProfile,
  Product,
  PurchaseInvoice,
  SaleInvoice,
  StockAdjustment,
  Supplier,
  SyncOperation,
  UserRole,
  UserStatus,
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
  nextSaleSeq?: number;
  serverTimestamp?: string;
}

export interface AuthSessionResponse {
  token: string;
  snapshot: CloudSnapshot;
  activeUserId?: string;
  sessionMode?: 'TERMINAL' | 'PERSONAL';
}

export interface TeamMemberSummary extends AppUser {
  hasPassword: boolean;
  hasPin: boolean;
  hasPendingInvite: boolean;
  inviteExpiresAt: string | null;
  effectivePermissions: string[];
}

export interface SyncStreamEvent {
  type: 'SYNC_INIT' | 'SYNC_UPDATED';
  pharmacyId: string;
  syncRevision: number;
  serverTimestamp: string;
  sourceDeviceId?: string;
}

export interface TeamAccountabilityApiRow {
  userId: string;
  userName: string;
  role: UserRole;
  status: UserStatus;
  isHistoricalOnly: boolean;
  completedSalesCount: number;
  completedSalesTotal: number;
  completedNetProfit: number | null;
  returnedSalesCount: number;
  returnedSalesTotal: number;
  voidedSalesCount: number;
  voidedSalesTotal: number;
  paymentBreakdown: { CASH: number; INSTAPAY: number; WALLET: number; CARD: number } | null;
  purchasesCount: number;
  stockAdjustmentsCount: number;
  auditActionsCount: number;
  lastActivityAt: string | null;
}

export interface TeamAccountabilityApiResponse {
  employees: TeamAccountabilityApiRow[];
  totals: {
    completedSalesCount: number;
    completedSalesTotal: number;
    completedNetProfit: number | null;
    returnedSalesCount: number;
    returnedSalesTotal: number;
    voidedSalesCount: number;
    voidedSalesTotal: number;
    paymentBreakdown: { CASH: number; INSTAPAY: number; WALLET: number; CARD: number } | null;
    purchasesCount: number;
    stockAdjustmentsCount: number;
  };
  redacted: {
    profitHidden: boolean;
    paymentBreakdownHidden: boolean;
  };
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

  private static async request<T>(
    path: string,
    options: RequestInit & { suppressAuthEvent?: boolean } = {}
  ): Promise<T> {
    if (!this.isEffectivelyOnline()) {
      throw new Error('OFFLINE_MODE');
    }

    const { suppressAuthEvent, ...fetchOptions } = options;
    const token = this.getToken();
    const headers: Record<string, string> = {
      ...((fetchOptions.headers as Record<string, string>) ?? {}),
    };
    if (fetchOptions.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...fetchOptions,
      cache: 'no-store',
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (
        !suppressAuthEvent &&
        token &&
        (res.status === 401 || (res.status === 403 && data?.code === 'USER_SUSPENDED'))
      ) {
        window.dispatchEvent(
          new CustomEvent('pharma-auth-error', {
            detail: { status: res.status, code: data?.code, error: data?.error },
          })
        );
      }
      throw new Error(data?.error ?? `HTTP Error ${res.status}`);
    }
    return data as T;
  }

  static async startDemoSession(existingDemoId?: string): Promise<AuthSessionResponse> {
    return this.request('/api/auth/demo', {
      method: 'POST',
      suppressAuthEvent: true,
      body: JSON.stringify({ existingDemoId }),
    });
  }

  static async registerPharmacy(payload: {
    pharmacyName: string;
    ownerName: string;
    phone: string;
    address: string;
    password: string;
    ownerPin?: string;
    preloadEgyptianCatalog: boolean;
  }): Promise<AuthSessionResponse> {
    return this.request('/api/auth/register', {
      method: 'POST',
      suppressAuthEvent: true,
      body: JSON.stringify(payload),
    });
  }

  static async loginPharmacy(payload: {
    phone: string;
    password?: string;
    username?: string;
    memberPhone?: string;
    pinCode?: string;
  }): Promise<AuthSessionResponse> {
    return this.request('/api/auth/login', {
      method: 'POST',
      suppressAuthEvent: true,
      body: JSON.stringify(payload),
    });
  }

  static async activateInvite(payload: {
    phone: string;
    inviteCode: string;
    password?: string;
    pinCode: string;
  }): Promise<AuthSessionResponse> {
    return this.request('/api/auth/activate-invite', {
      method: 'POST',
      suppressAuthEvent: true,
      body: JSON.stringify(payload),
    });
  }

  static async switchUser(payload: {
    userId: string;
    pinCode: string;
  }): Promise<{
    token: string;
    user: AppUser;
    activeUserId: string;
    sessionMode: 'TERMINAL';
  }> {
    return this.request('/api/auth/switch-user', {
      method: 'POST',
      suppressAuthEvent: true,
      body: JSON.stringify(payload),
    });
  }

  static async updateMyCredentials(payload: {
    currentPinOrPassword?: string;
    newPinCode?: string;
    newPassword?: string;
  }): Promise<{ token: string; user: AppUser; syncRevision: number }> {
    return this.request('/api/auth/me/credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // --- Team Management & Accountability ---
  static async listTeamMembers(): Promise<{
    members: TeamMemberSummary[];
    primaryOwnerId?: string | null;
  }> {
    return this.request('/api/team/members', { method: 'GET' });
  }

  static async createTeamMember(payload: {
    name: string;
    username?: string;
    phone?: string;
    role: 'ADMIN' | 'STAFF';
    permissionOverrides?: PermissionOverrides;
    initialPinCode?: string;
    generateInvite?: boolean;
  }): Promise<{
    member: TeamMemberSummary;
    inviteCode: string | null;
    inviteExpiresAt: string | null;
    syncRevision: number;
  }> {
    return this.request('/api/team/members', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async updateTeamMember(
    memberId: string,
    payload: {
      name?: string;
      username?: string;
      phone?: string;
      role?: 'ADMIN' | 'STAFF';
      permissionOverrides?: PermissionOverrides;
      resetToRoleDefaults?: boolean;
      temporaryPinCode?: string;
      regenerateInvite?: boolean;
    }
  ): Promise<{
    member: TeamMemberSummary;
    inviteCode: string | null;
    inviteExpiresAt: string | null;
    syncRevision: number;
  }> {
    return this.request(`/api/team/members/${encodeURIComponent(memberId)}/update`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  static async changeTeamMemberStatus(
    memberId: string,
    status: UserStatus
  ): Promise<{ member: TeamMemberSummary; syncRevision: number }> {
    return this.request(`/api/team/members/${encodeURIComponent(memberId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
  }

  static async deleteTeamMember(
    memberId: string
  ): Promise<{ deletedMemberId: string; syncRevision: number }> {
    return this.request(`/api/team/members/${encodeURIComponent(memberId)}/delete`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  static async fetchAuditLogs(params?: {
    userId?: string;
    action?: string;
    category?: 'ALL' | 'SALES' | 'INVENTORY' | 'TEAM';
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ logs: AuditLogEntry[]; total: number; hasMore: boolean; nextOffset: number }> {
    const qs = new URLSearchParams();
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.action) qs.set('action', params.action);
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    const query = qs.toString();
    return this.request(`/api/audit-logs${query ? `?${query}` : ''}`, { method: 'GET' });
  }

  static async fetchTeamAccountability(params?: {
    from?: string;
    to?: string;
  }): Promise<TeamAccountabilityApiResponse> {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const query = qs.toString();
    return this.request(`/api/reports/team-accountability${query ? `?${query}` : ''}`, {
      method: 'GET',
    });
  }

  // --- Sync & Backup ---
  static async pushSyncOperations(operations: SyncOperation[]): Promise<{
    appliedIds: string[];
    skippedDuplicateIds: string[];
    conflicts: { operationId: string; reason: string }[];
    syncRevision: number;
    nextSaleSeq?: number;
    reassignedReceipts?: Record<string, string>;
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

  // --- Central Catalog ---
  static async searchCentralCatalog(params: {
    query: string;
    limit?: number;
    signal?: AbortSignal;
  }): Promise<{
    items: CentralCatalogItem[];
    engine: 'meilisearch' | 'postgres-fallback';
    isBarcodeQuery: boolean;
    catalogVersion: number;
  }> {
    const qs = new URLSearchParams({
      q: params.query,
      limit: String(params.limit ?? 8),
    });
    return this.request(`/api/catalog/search?${qs.toString()}`, {
      method: 'GET',
      signal: params.signal,
    });
  }

  static async lookupCentralBarcode(
    barcode: string,
    signal?: AbortSignal
  ): Promise<{
    items: CentralCatalogItem[];
    engine: 'meilisearch' | 'postgres-fallback';
    catalogVersion: number;
  }> {
    return this.request(`/api/catalog/barcode/${encodeURIComponent(barcode)}`, {
      method: 'GET',
      signal,
    });
  }

  static async fetchCatalogDelta(params: {
    sinceVersion: number;
    afterId?: string;
    limit?: number;
    prioritizeBarcoded?: boolean;
  }): Promise<{
    currentVersion: number;
    items: CentralCatalogItem[];
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const qs = new URLSearchParams({
      sinceVersion: String(params.sinceVersion),
      limit: String(params.limit ?? 500),
      prioritizeBarcoded: params.prioritizeBarcoded === false ? 'false' : 'true',
    });
    if (params.afterId) {
      qs.set('afterId', params.afterId);
    }
    return this.request(`/api/catalog/changes?${qs.toString()}`, {
      method: 'GET',
    });
  }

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
      if (res.status === 401 || res.status === 403) {
        window.dispatchEvent(
          new CustomEvent('pharma-auth-error', {
            detail: { status: res.status },
          })
        );
      }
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
