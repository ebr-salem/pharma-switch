import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  FilePlus2,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { getRoleLabelArabic, getRoleLabelEnglish, isMemberActive } from '@pharma/shared-domain';
import { canAccessNavTab, useApp, type NavTab } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';

const NAV_ITEMS: {
  id: NavTab;
  labelAr: string;
  labelEn: string;
  shortAr: string;
  shortEn: string;
  hintAr: string;
  hintEn: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'pos',
    labelAr: 'نقطة البيع (POS)',
    labelEn: 'Point of Sale',
    shortAr: 'البيع',
    shortEn: 'POS',
    hintAr: 'كاشير سريع وتجزئة',
    hintEn: 'Fast cashier & units',
    icon: ShoppingCart,
  },
  {
    id: 'purchases',
    labelAr: 'فواتير المشتريات',
    labelEn: 'Purchases',
    shortAr: 'المشتريات',
    shortEn: 'Buy',
    hintAr: 'موردين وبونص ومديونيات',
    hintEn: 'Suppliers & bonus',
    icon: FilePlus2,
  },
  {
    id: 'inventory',
    labelAr: 'المخزون والجرد',
    labelEn: 'Inventory',
    shortAr: 'المخزن',
    shortEn: 'Stock',
    hintAr: 'أرصدة وصلاحيات وتسوية',
    hintEn: 'Stock & expiry',
    icon: Boxes,
  },
  {
    id: 'dashboard',
    labelAr: 'ملخص المالك اليومي',
    labelEn: 'Daily Summary',
    shortAr: 'الملخص',
    shortEn: 'Report',
    hintAr: 'المبيعات والربح والتنبيهات',
    hintEn: 'Sales & alerts',
    icon: BarChart3,
  },
  {
    id: 'settings',
    labelAr: 'الإدارة والفريق والأمان',
    labelEn: 'Team & Security',
    shortAr: 'الإدارة',
    shortEn: 'Admin',
    hintAr: 'الفريق والصلاحيات والسجل',
    hintEn: 'Roles, logs & backup',
    icon: ShieldCheck,
  },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activePharmacy,
    activeUser,
    pharmacyUsers,
    activeTab,
    setActiveTab,
    sessionMode,
    locale,
    setLocale,
    isOnline,
    isSimulatedOffline,
    toggleSimulatedOffline,
    pendingSyncCount,
    isSyncing,
    triggerSyncNow,
    switchActiveUser,
    lockCurrentShift,
    logoutPharmacy,
    canInstallPwa,
    installPwa,
    showToast,
  } = useApp();

  const [showUserSwitcher, setShowUserSwitcher] = useState(false);
  const [selectedSwitchUser, setSelectedSwitchUser] = useState<string>('');
  const [pinInput, setPinInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const activeMembers = useMemo(
    () => pharmacyUsers.filter((u) => isMemberActive(u)),
    [pharmacyUsers]
  );

  const visibleNavItems = useMemo(() => {
    if (!activeUser) return [];
    return NAV_ITEMS.filter((item) => canAccessNavTab(activeUser, item.id));
  }, [activeUser]);

  const roleLabel = (role: string) =>
    locale === 'en' ? getRoleLabelEnglish(role) : getRoleLabelArabic(role);

  const handleUserSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSwitchUser) {
      showToast(t(locale, 'اختر المستخدم أولاً.', 'Please choose a user first.'), 'error');
      return;
    }
    setUnlocking(true);
    try {
      await switchActiveUser(selectedSwitchUser, pinInput);
      setShowUserSwitcher(false);
      setPinInput('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'رمز PIN غير صحيح', 'Invalid PIN'),
        'error'
      );
    } finally {
      setUnlocking(false);
    }
  };

  // Shift Lock Screen when pharmacy is loaded on a terminal with no active verified member
  if (activePharmacy && !activeUser) {
    const defaultId = selectedSwitchUser || activeMembers[0]?.id || '';
    return (
      <div className="min-h-screen bg-ps-ground text-ps-navy flex flex-col items-center justify-center p-4">
        <div className="ps-card w-full max-w-md p-6 space-y-5 shadow-ps-elevated">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-ps-border">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-ps-dark text-white flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-brand-400" />
              </div>
              <div className="min-w-0">
                <h1 className="font-extrabold text-base text-ps-navy truncate">
                  {activePharmacy.name}
                </h1>
                <p className="text-xs text-ps-muted font-semibold">
                  {t(locale, 'الوردية مقفلة — اختر حسابك وأدخل رمز الـ PIN', 'Shift locked — select your account & enter PIN')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-ps-navy shrink-0 inline-flex items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              if (!selectedSwitchUser && defaultId) {
                e.preventDefault();
                setUnlocking(true);
                void switchActiveUser(defaultId, pinInput)
                  .then(() => setPinInput(''))
                  .catch((err) =>
                    showToast(err instanceof Error ? err.message : t(locale, 'رمز PIN غير صحيح', 'Invalid PIN'), 'error')
                  )
                  .finally(() => setUnlocking(false));
                return;
              }
              void handleUserSwitch(e);
            }}
            className="space-y-4"
          >
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {activeMembers.map((u) => {
                const isSelected = (selectedSwitchUser || defaultId) === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedSwitchUser(u.id);
                      if (activePharmacy.isDemo && u.pinCode) {
                        setPinInput(u.pinCode);
                      }
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors ${
                      locale === 'en' ? 'text-left' : 'text-right'
                    } ${
                      isSelected
                        ? 'border-brand-600 bg-brand-50 text-ps-navy'
                        : 'border-ps-border bg-white hover:bg-ps-recessed'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold flex items-center gap-1.5">
                        <span className="truncate">{u.name}</span>
                        {isSelected && <Check className="w-4 h-4 text-brand-700 shrink-0" />}
                      </div>
                      <div className="text-xs text-slate-500 font-semibold">
                        {roleLabel(u.role)}
                      </div>
                    </div>
                    {activePharmacy.isDemo && u.pinCode && (
                      <span className="ps-code text-[11px] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md text-slate-700 font-semibold shrink-0">
                        PIN: {u.pinCode}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="lock-pin-input"
                className="block text-xs font-extrabold text-slate-700 mb-1.5"
              >
                {t(locale, 'رمز الدخول السريع (PIN)', 'Quick Shift PIN')}
              </label>
              <input
                id="lock-pin-input"
                type="password"
                inputMode="numeric"
                dir="ltr"
                maxLength={6}
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••"
                className="ps-input text-center tracking-[0.35em] font-extrabold text-lg ps-num"
              />
            </div>

            <button
              type="submit"
              disabled={unlocking || activeMembers.length === 0}
              className="ps-btn-primary w-full py-3"
            >
              {unlocking
                ? t(locale, 'جاري الفتح...', 'Unlocking...')
                : t(locale, 'فتح الوردية', 'Unlock Shift')}
            </button>
          </form>

          <button
            type="button"
            onClick={() => void logoutPharmacy()}
            className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{t(locale, 'تسجيل خروج من الصيدلية', 'Sign out of pharmacy')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-ps-ground text-ps-navy">
      {/* Sticky Operational Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-ps-border px-2.5 sm:px-5 py-2">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Brand Mark + Active Pharmacy & Staff Switcher */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-ps-recessed border border-ps-border flex items-center justify-center p-1.5 shrink-0 hover:border-brand-400 transition-colors"
              title={t(locale, 'العودة إلى نقطة البيع', 'Back to POS')}
            >
              <img
                src="/brand/logo-mark.png"
                alt="PharmaSwitch"
                className="w-full h-full object-contain"
              />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-xs sm:text-base text-ps-navy truncate max-w-[130px] xs:max-w-[180px] sm:max-w-xs">
                  {activePharmacy?.name}
                </h1>
                {activePharmacy?.isDemo && (
                  <span className="px-1.5 sm:px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-amber-100 text-amber-900 border border-amber-200 shrink-0">
                    {t(locale, 'تجريبي', 'Demo')}
                  </span>
                )}
              </div>

              {activeUser && sessionMode === 'TERMINAL' ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSwitchUser(activeUser.id);
                    setPinInput('');
                    setShowUserSwitcher(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-brand-700 hover:text-brand-900 font-bold max-w-full"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0 text-brand-600" />
                  <span className="truncate max-w-[105px] sm:max-w-[180px]">{activeUser.name}</span>
                  <span className="hidden sm:inline text-slate-400">
                    ({roleLabel(activeUser.role)})
                  </span>
                  <span className="text-slate-500 inline-flex items-center gap-0.5 shrink-0">
                    <span>• {t(locale, 'تبديل', 'Switch')}</span>
                    <ChevronDown className="w-3 h-3" />
                  </span>
                </button>
              ) : activeUser ? (
                <div className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-brand-700 font-bold max-w-full">
                  <UserCheck className="w-3.5 h-3.5 shrink-0 text-brand-600" />
                  <span className="truncate max-w-[140px] sm:max-w-[200px]">{activeUser.name}</span>
                  <span className="hidden sm:inline text-slate-400">
                    ({roleLabel(activeUser.role)})
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Language Toggle + Lock + PWA Install + Offline Simulator + Sync Pill */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              title={locale === 'ar' ? 'Switch to English (LTR)' : 'التبديل للعربية (RTL)'}
              className="min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl bg-ps-recessed text-slate-700 border border-ps-border hover:bg-slate-100 text-xs font-extrabold flex items-center gap-1 transition-colors"
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            {sessionMode === 'TERMINAL' && activeUser && (
              <button
                type="button"
                onClick={() => void lockCurrentShift()}
                title={t(locale, 'قفل الوردية', 'Lock shift')}
                aria-label={t(locale, 'قفل الوردية', 'Lock shift')}
                className="min-h-[38px] px-2 py-1.5 rounded-xl bg-ps-recessed text-slate-700 border border-ps-border hover:bg-slate-100 text-xs font-extrabold flex items-center gap-1 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}

            {canInstallPwa && (
              <button
                type="button"
                onClick={() => void installPwa()}
                className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-brand-50 text-brand-800 border border-brand-200 text-xs font-extrabold hover:bg-brand-100 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t(locale, 'تثبيت التطبيق', 'Install')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleSimulatedOffline}
              title={
                isSimulatedOffline
                  ? t(locale, 'إعادة الاتصال بالسحابة', 'Reconnect to cloud')
                  : t(locale, 'اختبر كفاءة البيع عند انقطاع الإنترنت في الصيدلية', 'Test offline sales mode')
              }
              aria-label={
                isSimulatedOffline
                  ? t(locale, 'إعادة الاتصال', 'Reconnect')
                  : t(locale, 'جرّب قطع النت', 'Simulate offline')
              }
              className={`min-h-[38px] px-2 sm:px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors flex items-center gap-1.5 ${
                isSimulatedOffline
                  ? 'bg-amber-500 text-ps-dark border-amber-600 shadow-sm'
                  : 'bg-ps-recessed text-slate-700 border-ps-border hover:bg-slate-100'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">
                {isSimulatedOffline
                  ? t(locale, 'إعادة الاتصال', 'Reconnect')
                  : t(locale, 'جرّب قطع النت', 'Go Offline')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              title={t(locale, 'اضغط للمزامنة الفورية مع السحابة', 'Sync now with cloud')}
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold border flex items-center gap-1.5 transition-colors ps-num ${
                !isOnline
                  ? 'bg-amber-50 text-amber-950 border-amber-300'
                  : pendingSyncCount > 0 || isSyncing
                    ? 'bg-sky-50 text-sky-950 border-sky-300'
                    : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70'
              }`}
            >
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-700 shrink-0" />
              ) : isOnline ? (
                <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              )}

              <span className="whitespace-nowrap">
                {!isOnline ? (
                  pendingSyncCount > 0 ? (
                    <>
                      <span>{t(locale, 'أوفلاين', 'Offline')}</span>
                      <span className="sm:hidden"> ({pendingSyncCount})</span>
                      <span className="hidden sm:inline">
                        {' '}
                        ({pendingSyncCount} {t(locale, 'بالانتظار', 'pending')})
                      </span>
                    </>
                  ) : (
                    <span>{t(locale, 'أوفلاين', 'Offline')}</span>
                  )
                ) : isSyncing ? (
                  t(locale, 'جاري المزامنة...', 'Syncing...')
                ) : pendingSyncCount > 0 ? (
                  `${t(locale, 'مزامنة', 'Sync')} (${pendingSyncCount})`
                ) : (
                  t(locale, 'متزامن', 'Synced')
                )}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex">
        <aside
          className={`hidden lg:flex flex-col w-64 shrink-0 p-4 ${
            locale === 'en' ? 'border-r' : 'border-l'
          } border-ps-border bg-white`}
        >
          <div className="sticky top-20 flex flex-col gap-5">
            <div className="px-2 pt-1 pb-3 border-b border-ps-border flex items-center justify-between">
              <img
                src="/brand/logo-wordmark-light.png"
                alt="PharmaSwitch"
                className="h-9 w-auto object-contain"
              />
            </div>

            <nav aria-label={t(locale, 'القائمة الرئيسية', 'Main menu')} className="space-y-1.5">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-colors duration-150 ${
                      locale === 'en' ? 'text-left' : 'text-right'
                    } ${
                      active
                        ? 'bg-ps-dark text-white shadow-sm'
                        : 'text-slate-700 hover:bg-ps-recessed hover:text-ps-navy'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold leading-tight truncate">
                        {locale === 'en' ? item.labelEn : item.labelAr}
                      </div>
                      <div
                        className={`text-[11px] font-medium truncate mt-0.5 ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {locale === 'en' ? item.hintEn : item.hintAr}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>

            <div className="rounded-xl bg-ps-recessed border border-ps-border p-3 space-y-1.5 text-[11px] text-slate-600">
              <div className="font-extrabold text-ps-navy">
                {t(locale, 'اختصارات الكاشير السريعة', 'Cashier Shortcuts')}
              </div>
              <div className="flex items-center justify-between">
                <span>{t(locale, 'تركيز البحث / الباركود', 'Focus Search / Barcode')}</span>
                <kbd className="ps-code px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-bold text-ps-navy">
                  F2
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>{t(locale, 'تحصيل نقدي فوري', 'Instant Cash Checkout')}</span>
                <kbd className="ps-code px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-bold text-ps-navy">
                  F9
                </kbd>
              </div>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 pb-24 lg:pb-10">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label={t(locale, 'التنقل السريع', 'Quick navigation')}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-ps-border safe-bottom shadow-[0_-2px_10px_rgba(15,23,42,0.05)]"
      >
        <div
          className="grid gap-0.5 px-1 pt-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, visibleNavItems.length)}, minmax(0, 1fr))` }}
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center min-h-[52px] py-1 rounded-xl transition-colors duration-150 ${
                  active
                    ? 'text-brand-800 font-extrabold'
                    : 'text-slate-500 hover:text-ps-navy font-semibold'
                }`}
              >
                <div
                  className={`px-2.5 sm:px-3.5 py-1 rounded-full transition-colors duration-150 ${
                    active ? 'bg-brand-100 text-brand-800' : ''
                  }`}
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <span className="text-[10px] sm:text-[11px] mt-0.5 leading-tight truncate max-w-full px-0.5">
                  {locale === 'en' ? item.shortEn : item.shortAr}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quick Staff / Shift PIN Switcher Modal (TERMINAL mode only) */}
      {showUserSwitcher && sessionMode === 'TERMINAL' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shift-switch-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-ps-border">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h3 id="shift-switch-title" className="font-extrabold text-base text-ps-navy">
                  {t(locale, 'تبديل المستخدم / الوردية', 'Switch User / Shift')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowUserSwitcher(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUserSwitch} className="space-y-4">
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {activeMembers.map((u) => {
                  const isSelected = selectedSwitchUser === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedSwitchUser(u.id);
                        if (activePharmacy?.isDemo && u.pinCode) {
                          setPinInput(u.pinCode);
                        }
                      }}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors ${
                        locale === 'en' ? 'text-left' : 'text-right'
                      } ${
                        isSelected
                          ? 'border-brand-600 bg-brand-50 text-ps-navy'
                          : 'border-ps-border bg-white hover:bg-ps-recessed'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold flex items-center gap-1.5">
                          <span className="truncate">{u.name}</span>
                          {isSelected && <Check className="w-4 h-4 text-brand-700 shrink-0" />}
                        </div>
                        <div className="text-xs text-slate-500 font-semibold">
                          {roleLabel(u.role)}
                        </div>
                      </div>
                      {activePharmacy?.isDemo && u.pinCode && (
                        <span className="ps-code text-[11px] bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md text-slate-700 font-semibold shrink-0">
                          PIN: {u.pinCode}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="shift-pin-input"
                  className="block text-xs font-extrabold text-slate-700 mb-1.5"
                >
                  {t(locale, 'رمز الدخول السريع (PIN)', 'Quick Shift PIN')}
                </label>
                <input
                  id="shift-pin-input"
                  type="password"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="ps-input text-center tracking-[0.35em] font-extrabold text-lg ps-num"
                />
              </div>

              <button type="submit" disabled={unlocking} className="ps-btn-primary w-full py-3">
                {unlocking
                  ? t(locale, 'جاري التحقق...', 'Verifying...')
                  : t(locale, 'تأكيد التبديل', 'Confirm Switch')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
