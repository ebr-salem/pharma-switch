import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { AppUser, PharmacyProfile } from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { ApiClient } from '../../infrastructure/api/ApiClient';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';

export type NavTab = 'pos' | 'purchases' | 'inventory' | 'dashboard' | 'settings';

export interface ToastMessage {
  id: number;
  text: string;
  type: 'success' | 'error' | 'info';
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface AppContextValue {
  activePharmacy: PharmacyProfile | null;
  activeUser: AppUser | null;
  pharmacyUsers: AppUser[];
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  isOnline: boolean;
  isSimulatedOffline: boolean;
  toggleSimulatedOffline: () => void;
  pendingSyncCount: number;
  isSyncing: boolean;
  triggerSyncNow: () => Promise<void>;
  switchActiveUser: (userId: string, pinCode: string) => Promise<void>;
  logoutPharmacy: () => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  canInstallPwa: boolean;
  installPwa: () => Promise<void>;
  isBootstrapping: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [isOnline, setIsOnline] = useState<boolean>(() => ApiClient.isEffectivelyOnline());
  const [isSimulatedOffline, setIsSimulatedOffline] = useState<boolean>(() =>
    ApiClient.isSimulatedOffline()
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  const showToast = useCallback((text: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const activePharmacyId = useLiveQuery(async () => {
    const rec = await localDb.meta.get('activePharmacyId');
    return rec?.value ?? null;
  }, []);

  const activeUserId = useLiveQuery(async () => {
    const rec = await localDb.meta.get('activeUserId');
    return rec?.value ?? null;
  }, []);

  const activePharmacy = useLiveQuery(async () => {
    if (!activePharmacyId) return null;
    return (await localDb.pharmacies.get(activePharmacyId)) ?? null;
  }, [activePharmacyId]) ?? null;

  const pharmacyUsers = useLiveQuery(async () => {
    if (!activePharmacyId) return [];
    return localDb.users.where('pharmacyId').equals(activePharmacyId).toArray();
  }, [activePharmacyId]) ?? [];

  const activeUser =
    pharmacyUsers.find((u) => u.id === activeUserId) ?? pharmacyUsers[0] ?? null;

  const pendingSyncCount = useLiveQuery(async () => {
    if (!activePharmacyId) return 0;
    return localDb.syncQueue.where('pharmacyId').equals(activePharmacyId).count();
  }, [activePharmacyId]) ?? 0;

  useEffect(() => {
    if (activePharmacyId !== undefined) {
      setIsBootstrapping(false);
    }
  }, [activePharmacyId]);

  const triggerSyncNow = useCallback(async () => {
    if (!activePharmacyId) return;
    if (!ApiClient.isEffectivelyOnline()) {
      showToast('أنت في وضع عدم الاتصال حالياً. كل العمليات محفوظة بأمان على جهازك.', 'info');
      return;
    }
    setIsSyncing(true);
    try {
      const res = await OfflinePharmacyService.synchronizePharmacy(activePharmacyId, {
        forcePull: true,
      });
      if (res.syncedCount > 0) {
        showToast(`تم رفع ${res.syncedCount} عملية وتحديث البيانات من السحابة بنجاح`, 'success');
      } else if (res.online) {
        showToast('تمت المزامنة وتحديث كافة البيانات من السحابة بنجاح', 'success');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [activePharmacyId, showToast]);

  // Two-Way Sync Triggers:
  // 1) Immediate on internet reconnect ('online') & app open / tab focus ('visibilitychange' / 'focus')
  // 2) Real-Time SSE stream (/api/sync/events) for sub-second multi-device updates
  // 3) Lightweight 12s status check fallback when tab is visible
  // 4) Manual sync button (triggerSyncNow)
  useEffect(() => {
    const updateNetState = () => {
      const online = ApiClient.isEffectivelyOnline();
      setIsOnline(online);
      setIsSimulatedOffline(ApiClient.isSimulatedOffline());
      if (online && activePharmacyId) {
        void OfflinePharmacyService.synchronizePharmacy(activePharmacyId);
      }
    };

    const onVisibilityOrFocus = () => {
      if (
        document.visibilityState === 'visible' &&
        ApiClient.isEffectivelyOnline() &&
        activePharmacyId
      ) {
        void OfflinePharmacyService.synchronizePharmacy(activePharmacyId);
      }
    };

    window.addEventListener('online', updateNetState);
    window.addEventListener('offline', updateNetState);
    window.addEventListener('pharma-network-toggle', updateNetState);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    // Trigger full two-way sync on initial mount when pharmacy is active
    if (activePharmacyId && ApiClient.isEffectivelyOnline()) {
      void OfflinePharmacyService.synchronizePharmacy(activePharmacyId);
    }

    // Lightweight periodic revision check while tab is visible (resilient fallback)
    const fallbackTimer = window.setInterval(() => {
      if (
        activePharmacyId &&
        document.visibilityState === 'visible' &&
        ApiClient.isEffectivelyOnline()
      ) {
        void OfflinePharmacyService.synchronizePharmacy(activePharmacyId);
      }
    }, 12_000);

    return () => {
      window.removeEventListener('online', updateNetState);
      window.removeEventListener('offline', updateNetState);
      window.removeEventListener('pharma-network-toggle', updateNetState);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.clearInterval(fallbackTimer);
    };
  }, [activePharmacyId]);

  // Real-Time Server-Sent Events (SSE) subscription for instant multi-device updates
  useEffect(() => {
    if (!activePharmacyId || !isOnline || !ApiClient.hasToken()) {
      return;
    }

    let cancelled = false;
    let currentAbort: AbortController | null = null;
    let reconnectTimer: number | null = null;
    let backoffMs = 1500;

    const connectLoop = async () => {
      if (cancelled || !ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) {
        return;
      }

      const controller = new AbortController();
      currentAbort = controller;

      try {
        await ApiClient.connectSyncEventsStream({
          signal: controller.signal,
          onEvent: (evt) => {
            backoffMs = 1500; // Reset backoff on healthy stream data
            if (evt.pharmacyId !== activePharmacyId) return;
            // Ignore self-echo when we already pushed from this tab unless revision jumped higher
            if (
              evt.type === 'SYNC_UPDATED' &&
              evt.sourceDeviceId &&
              evt.sourceDeviceId === ApiClient.getDeviceId()
            ) {
              return;
            }
            void OfflinePharmacyService.synchronizePharmacy(activePharmacyId, {
              expectedMinRevision: evt.syncRevision,
            });
          },
        });
      } catch {
        // Stream ended or dropped; schedule reconnect below if still active & online
      }

      if (!cancelled && ApiClient.isEffectivelyOnline()) {
        const delay = backoffMs;
        backoffMs = Math.min(15_000, backoffMs * 2);
        reconnectTimer = window.setTimeout(() => {
          void connectLoop();
        }, delay);
      }
    };

    void connectLoop();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (currentAbort) {
        currentAbort.abort();
      }
    };
  }, [activePharmacyId, isOnline]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const toggleSimulatedOffline = useCallback(() => {
    const next = !ApiClient.isSimulatedOffline();
    ApiClient.setSimulatedOffline(next);
    if (next) {
      showToast('تم تفعيل محاكاة انقطاع الإنترنت! جرّب البيع الآن وستُحفظ الفواتير محلياً.', 'info');
    } else {
      showToast('عاد الاتصال بالسحابة — جاري مزامنة العمليات المعلقة تلقائياً...', 'success');
    }
  }, [showToast]);

  const switchActiveUser = useCallback(
    async (userId: string, pinCode: string) => {
      const target = pharmacyUsers.find((u) => u.id === userId);
      if (!target) throw new Error('المستخدم غير موجود.');
      if (target.pinCode !== pinCode.trim()) {
        throw new Error('رمز الـ PIN غير صحيح.');
      }
      await localDb.meta.put({ key: 'activeUserId', value: target.id });
      showToast(`تم التبديل إلى: ${target.name}`, 'success');
    },
    [pharmacyUsers, showToast]
  );

  const logoutPharmacy = useCallback(async () => {
    if (pendingSyncCount > 0 && ApiClient.isEffectivelyOnline() && activePharmacyId) {
      await OfflinePharmacyService.syncPendingOperations(activePharmacyId);
    }
    ApiClient.setToken(null);
    await localDb.meta.delete('activePharmacyId');
    await localDb.meta.delete('activeUserId');
    setActiveTab('pos');
  }, [pendingSyncCount, activePharmacyId]);

  const installPwa = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  }, [deferredPrompt]);

  return (
    <AppContext.Provider
      value={{
        activePharmacy,
        activeUser,
        pharmacyUsers,
        activeTab,
        setActiveTab,
        isOnline,
        isSimulatedOffline,
        toggleSimulatedOffline,
        pendingSyncCount,
        isSyncing,
        triggerSyncNow,
        switchActiveUser,
        logoutPharmacy,
        showToast,
        canInstallPwa: Boolean(deferredPrompt),
        installPwa,
        isBootstrapping,
      }}
    >
      {children}

      {/* Floating Crisp Toast Stack (Anchored away from RTL primary search & titles) */}
      <div
        role="status"
        aria-live="polite"
        className="fixed top-16 inset-x-3 sm:inset-x-auto sm:left-5 z-50 flex flex-col gap-2 sm:w-full sm:max-w-sm pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto ps-modal-panel px-4 py-3 rounded-xl shadow-ps-elevated border text-xs sm:text-sm font-bold flex items-center gap-2.5 ${
              t.type === 'error'
                ? 'bg-red-700 text-white border-red-800'
                : t.type === 'info'
                  ? 'bg-ps-dark text-white border-slate-800'
                  : 'bg-brand-800 text-white border-brand-900'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                t.type === 'error'
                  ? 'bg-red-300'
                  : t.type === 'info'
                    ? 'bg-amber-400'
                    : 'bg-brand-300'
              }`}
            />
            <span className="leading-snug">{t.text}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
