import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  hasAnyPermission,
  isMemberActive,
  type AppUser,
  type PharmacyProfile,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { ApiClient } from '../../infrastructure/api/ApiClient';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { CatalogSearchService } from '../../application/CatalogSearchService';
import type { Locale } from '../i18n/teamTranslations';
import { focusAndHighlightElement } from '../utils/sectionJump';

export type NavTab = 'pos' | 'purchases' | 'inventory' | 'dashboard' | 'settings';

export interface PendingSectionJump {
  targetId: string;
  nonce: number;
}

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
  pendingSectionJump: PendingSectionJump | null;
  jumpToSection: (tab: NavTab, targetId: string) => void;
  clearPendingSectionJump: () => void;
  sessionMode: 'TERMINAL' | 'PERSONAL';
  locale: Locale;
  isOnline: boolean;
  isSimulatedOffline: boolean;
  toggleSimulatedOffline: () => void;
  pendingSyncCount: number;
  isSyncing: boolean;
  triggerSyncNow: () => Promise<void>;
  switchActiveUser: (userId: string, pinCode: string) => Promise<void>;
  lockCurrentShift: () => Promise<void>;
  logoutPharmacy: () => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  canInstallPwa: boolean;
  installPwa: () => Promise<void>;
  isBootstrapping: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function canAccessNavTab(user: AppUser, tab: NavTab): boolean {
  if (!isMemberActive(user)) return false;
  switch (tab) {
    case 'pos':
      return hasAnyPermission(user, ['POS_SELL', 'POS_RETURN', 'SALES_VIEW_OWN', 'SALES_VIEW_ALL']);
    case 'purchases':
      return hasAnyPermission(user, ['PURCHASE_CREATE', 'SUPPLIERS_MANAGE']);
    case 'dashboard':
      return hasAnyPermission(user, [
        'SALES_VIEW_ALL',
        'VIEW_PROFIT_NUMBERS',
        'VIEW_EMPLOYEE_PERFORMANCE',
        'VIEW_PAYMENT_BREAKDOWN',
      ]);
    case 'inventory':
    case 'settings':
    default:
      return true;
  }
}

const VALID_NAV_TABS: readonly NavTab[] = ['pos', 'purchases', 'inventory', 'dashboard', 'settings'];

function readInitialNavTab(): NavTab {
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (VALID_NAV_TABS.includes(hash as NavTab)) {
    return hash as NavTab;
  }
  const saved = localStorage.getItem('pharma_active_tab');
  if (saved && VALID_NAV_TABS.includes(saved as NavTab)) {
    return saved as NavTab;
  }
  return 'pos';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTabState] = useState<NavTab>(() => readInitialNavTab());
  const setActiveTab = useCallback((tab: NavTab) => {
    setActiveTabState(tab);
    localStorage.setItem('pharma_active_tab', tab);
    if (!window.location.hash.startsWith('#activate')) {
      window.history.replaceState(null, '', `${window.location.pathname}#${tab}`);
    }
  }, []);
  const [pendingSectionJump, setPendingSectionJump] = useState<PendingSectionJump | null>(null);
  const jumpToSection = useCallback(
    (tab: NavTab, targetId: string) => {
      setActiveTab(tab);
      setPendingSectionJump({ targetId, nonce: Date.now() });
    },
    [setActiveTab]
  );
  const clearPendingSectionJump = useCallback(() => {
    setPendingSectionJump(null);
  }, []);
  const locale = 'ar' as Locale;
  const [isOnline, setIsOnline] = useState<boolean>(() => ApiClient.isEffectivelyOnline());
  const [isSimulatedOffline, setIsSimulatedOffline] = useState<boolean>(() =>
    ApiClient.isSimulatedOffline()
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  useEffect(() => {
    if (ApiClient.isSimulatedOffline()) {
      ApiClient.setSimulatedOffline(false);
    }
  }, []);

  useEffect(() => {
    localStorage.removeItem('pharma_locale');
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
  }, []);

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

  const sessionModeRaw = useLiveQuery(async () => {
    const rec = await localDb.meta.get('sessionMode');
    return rec?.value === 'PERSONAL' ? 'PERSONAL' : 'TERMINAL';
  }, []);
  const sessionMode: 'TERMINAL' | 'PERSONAL' = sessionModeRaw ?? 'TERMINAL';

  const activePharmacy = useLiveQuery(async () => {
    if (!activePharmacyId) return null;
    return (await localDb.pharmacies.get(activePharmacyId)) ?? null;
  }, [activePharmacyId]) ?? null;

  const pharmacyUsers = useLiveQuery(async () => {
    if (!activePharmacyId) return [];
    return localDb.users.where('pharmacyId').equals(activePharmacyId).toArray();
  }, [activePharmacyId]) ?? [];

  // Security invariant: never fall back to pharmacyUsers[0] (often the Owner)!
  const candidateUser = activeUserId ? pharmacyUsers.find((u) => u.id === activeUserId) ?? null : null;
  const activeUser = candidateUser && isMemberActive(candidateUser) ? candidateUser : null;

  const pendingSyncCount = useLiveQuery(async () => {
    if (!activePharmacyId) return 0;
    return localDb.syncQueue.where('pharmacyId').equals(activePharmacyId).count();
  }, [activePharmacyId]) ?? 0;

  useEffect(() => {
    if (activePharmacyId !== undefined) {
      setIsBootstrapping(false);
    }
  }, [activePharmacyId]);

  // Redirect away from tabs the current user no longer has permission to access
  useEffect(() => {
    if (!activeUser) return;
    if (!canAccessNavTab(activeUser, activeTab)) {
      if (canAccessNavTab(activeUser, 'pos')) setActiveTab('pos');
      else setActiveTab('inventory');
    }
  }, [activeUser, activeTab]);

  const logoutPharmacy = useCallback(async () => {
    if (pendingSyncCount > 0 && ApiClient.isEffectivelyOnline() && activePharmacyId) {
      await OfflinePharmacyService.syncPendingOperations(activePharmacyId);
    }
    ApiClient.setToken(null);
    OfflinePharmacyService.clearActorProofKeys();
    localStorage.removeItem('pharma_active_tab');
    await localDb.meta.delete('activePharmacyId');
    await localDb.meta.delete('activeUserId');
    await localDb.meta.delete('sessionMode');
    setActiveTabState('pos');
    if (window.location.hash && !window.location.hash.startsWith('#activate')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [pendingSyncCount, activePharmacyId]);

  const lockCurrentShift = useCallback(async () => {
    await localDb.meta.delete('activeUserId');
    showToast(
      locale === 'en' ? 'Shift locked. Enter your PIN to resume.' : 'تم قفل الوردية. أدخل رمز الـ PIN للمتابعة.',
      'info'
    );
  }, [locale, showToast]);

  // Handle server-side session revocation / suspension events cleanly
  useEffect(() => {
    const onAuthError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ status?: number; code?: string; error?: string }>).detail;
      const message =
        detail?.error ??
        (locale === 'en'
          ? 'Your session or permissions changed. Please sign in again.'
          : 'تغيرت صلاحياتك أو انتهت الجلسة. يرجى تسجيل الدخول مجدداً.');

      if (sessionMode === 'PERSONAL') {
        showToast(message, 'error');
        void logoutPharmacy();
      } else {
        void localDb.meta.delete('activeUserId');
        showToast(message, 'info');
      }
    };

    window.addEventListener('pharma-auth-error', onAuthError);
    return () => window.removeEventListener('pharma-auth-error', onAuthError);
  }, [sessionMode, locale, showToast, logoutPharmacy]);

  const triggerSyncNow = useCallback(async () => {
    if (!activePharmacyId) return;
    if (!ApiClient.isEffectivelyOnline()) {
      showToast(
        locale === 'en'
          ? 'You are offline. All operations are safely saved on this device.'
          : 'أنت في وضع عدم الاتصال حالياً. كل العمليات محفوظة بأمان على جهازك.',
        'info'
      );
      return;
    }
    setIsSyncing(true);
    try {
      const res = await OfflinePharmacyService.synchronizePharmacy(activePharmacyId, {
        forcePull: true,
      });
      if (res.syncedCount > 0) {
        showToast(
          locale === 'en'
            ? `Synced ${res.syncedCount} operation(s) and updated cloud data.`
            : `تم رفع ${res.syncedCount} عملية وتحديث البيانات من السحابة بنجاح`,
          'success'
        );
      } else if (res.online) {
        showToast(
          locale === 'en'
            ? 'Synced and refreshed all data from the cloud.'
            : 'تمت المزامنة وتحديث كافة البيانات من السحابة بنجاح',
          'success'
        );
      }
    } finally {
      setIsSyncing(false);
    }
  }, [activePharmacyId, locale, showToast]);

  // Two-Way Sync Triggers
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

    if (activePharmacyId && ApiClient.isEffectivelyOnline()) {
      void OfflinePharmacyService.synchronizePharmacy(activePharmacyId);
      void CatalogSearchService.syncLocalCatalogCacheInBackground();
    }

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

  // Real-Time Server-Sent Events (SSE) subscription for instant multi-device & permission updates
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
            backoffMs = 1500;
            if (evt.pharmacyId !== activePharmacyId) return;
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
        // Stream dropped; reconnect below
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
      showToast(
        locale === 'en'
          ? 'Offline simulation enabled! Sales will be saved locally.'
          : 'تم تفعيل محاكاة انقطاع الإنترنت! جرّب البيع الآن وستُحفظ الفواتير محلياً.',
        'info'
      );
    } else {
      showToast(
        locale === 'en'
          ? 'Back online — syncing pending operations automatically...'
          : 'عاد الاتصال بالسحابة — جاري مزامنة العمليات المعلقة تلقائياً...',
        'success'
      );
    }
  }, [locale, showToast]);

  const switchActiveUser = useCallback(
    async (userId: string, pinCode: string) => {
      if (!activePharmacyId) throw new Error('لا توجد صيدلية نشطة.');
      const target = pharmacyUsers.find((u) => u.id === userId);
      if (!target) throw new Error(locale === 'en' ? 'Member not found.' : 'المستخدم غير موجود.');

      const verified = await OfflinePharmacyService.verifyAndSwitchUser({
        pharmacyId: activePharmacyId,
        targetUser: target,
        pinCode,
        isDemo: Boolean(activePharmacy?.isDemo),
      });
      showToast(
        locale === 'en' ? `Switched to: ${verified.name}` : `تم التبديل إلى: ${verified.name}`,
        'success'
      );
    },
    [activePharmacyId, activePharmacy?.isDemo, pharmacyUsers, locale, showToast]
  );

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
        pendingSectionJump,
        jumpToSection,
        clearPendingSectionJump,
        sessionMode,
        locale,
        isOnline,
        isSimulatedOffline,
        toggleSimulatedOffline,
        pendingSyncCount,
        isSyncing,
        triggerSyncNow,
        switchActiveUser,
        lockCurrentShift,
        logoutPharmacy,
        showToast,
        canInstallPwa: Boolean(deferredPrompt),
        installPwa,
        isBootstrapping,
      }}
    >
      {children}

      <div
        role="status"
        aria-live="polite"
        className={`fixed top-16 inset-x-3 sm:inset-x-auto ${locale === 'en' ? 'sm:right-5' : 'sm:left-5'} z-[95] flex flex-col gap-2 sm:w-full sm:max-w-sm pointer-events-none`}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto ps-modal-panel px-4 py-3 rounded-[10px] shadow-ps-elevated border text-[13px] font-medium flex items-center gap-2.5 bg-surface ${
              t.type === 'error'
                ? 'border-danger-border text-danger'
                : t.type === 'info'
                  ? 'border-border-strong text-ink-primary'
                  : 'border-success-border text-success'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${
                t.type === 'error'
                  ? 'bg-danger'
                  : t.type === 'info'
                    ? 'bg-primary'
                    : 'bg-success'
              }`}
            />
            <span className="leading-snug text-ink-primary">{t.text}</span>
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

/**
 * Listens for a cross-tab `jumpToSection(tab, targetId)` request targeting `targetId`,
 * runs optional `onBeforeFocus` (e.g. switching a sub-tab), waits for layout commit,
 * then smoothly scrolls to and highlights `ref.current` with a green-to-transparent fade.
 */
export function useSectionJumpTarget(
  targetId: string,
  ref: React.RefObject<HTMLElement | null>,
  onBeforeFocus?: () => void
): void {
  const { pendingSectionJump, clearPendingSectionJump } = useApp();
  const onBeforeFocusRef = React.useRef(onBeforeFocus);
  onBeforeFocusRef.current = onBeforeFocus;

  useEffect(() => {
    if (!pendingSectionJump || pendingSectionJump.targetId !== targetId) return;

    onBeforeFocusRef.current?.();
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        focusAndHighlightElement(ref.current);
        clearPendingSectionJump();
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [pendingSectionJump, targetId, ref, clearPendingSectionJump]);
}
