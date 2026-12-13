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
      const res = await OfflinePharmacyService.syncPendingOperations(activePharmacyId);
      if (res.syncedCount > 0) {
        showToast(`تمت مزامنة ${res.syncedCount} عملية مع السحابة بنجاح`, 'success');
      }
    } finally {
      setIsSyncing(false);
    }
  }, [activePharmacyId, showToast]);

  // 3 Reliable Sync Triggers (PRD Page 7 & Page 29):
  // 1) Immediate on internet reconnect ('online')
  // 2) On app open / tab resume ('visibilitychange')
  // 3) Manual sync button (triggerSyncNow)
  useEffect(() => {
    const updateNetState = () => {
      const online = ApiClient.isEffectivelyOnline();
      setIsOnline(online);
      setIsSimulatedOffline(ApiClient.isSimulatedOffline());
      if (online && activePharmacyId) {
        void OfflinePharmacyService.syncPendingOperations(activePharmacyId);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && ApiClient.isEffectivelyOnline() && activePharmacyId) {
        void OfflinePharmacyService.syncPendingOperations(activePharmacyId);
      }
    };

    window.addEventListener('online', updateNetState);
    window.addEventListener('offline', updateNetState);
    window.addEventListener('pharma-network-toggle', updateNetState);
    document.addEventListener('visibilitychange', onVisibility);

    // Trigger on initial mount when pharmacy is active
    if (activePharmacyId && ApiClient.isEffectivelyOnline()) {
      void OfflinePharmacyService.syncPendingOperations(activePharmacyId);
    }

    return () => {
      window.removeEventListener('online', updateNetState);
      window.removeEventListener('offline', updateNetState);
      window.removeEventListener('pharma-network-toggle', updateNetState);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activePharmacyId]);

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

      {/* Floating Crisp Toast Stack */}
      <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[92vw] max-w-md pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-lg border text-sm font-semibold flex items-center justify-between transition-all ${
              t.type === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : t.type === 'info'
                  ? 'bg-amber-500 text-slate-950 border-amber-600'
                  : 'bg-teal-800 text-white border-teal-900'
            }`}
          >
            <span>{t.text}</span>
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
