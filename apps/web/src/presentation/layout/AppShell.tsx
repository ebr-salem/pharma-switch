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
import { cleanPharmacyDisplayName, cleanRoleSuffix, t } from '../i18n/teamTranslations';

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
    labelAr: 'المشتريات والموردون',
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
    labelAr: 'ملخص المالك',
    labelEn: 'Daily Summary',
    shortAr: 'الملخص',
    shortEn: 'Report',
    hintAr: 'المبيعات والربح والتنبيهات',
    hintEn: 'Sales & alerts',
    icon: BarChart3,
  },
  {
    id: 'settings',
    labelAr: 'الإدارة والأمان',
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
      <div className="min-h-screen bg-ps-ground text-ps-navy flex flex-col items-center justify-center p-3.5 sm:p-6">
        <div className="ps-card w-full max-w-md overflow-hidden shadow-ps-elevated">
          {/* Deep Navy Masthead Band */}
          <div className="bg-ps-dark text-white px-5 py-4 flex items-center justify-between gap-3">
            <img
              src="/brand/logo-wordmark-dark.png"
              alt="PharmaSwitch"
              className="h-8 w-auto object-contain"
            />
            <button
              type="button"
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-extrabold text-slate-100 shrink-0 inline-flex items-center gap-1.5 transition-colors"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>
          </div>
          <div className="h-1 bg-brand-600 w-full" />

          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex items-start gap-3 pb-3.5 border-b border-ps-border">
              <div className="w-10 h-10 rounded-lg bg-ps-recessed border border-ps-border text-ps-dark flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-brand-700" />
              </div>
              <div className="min-w-0">
                <h1 className="font-extrabold text-base text-ps-navy truncate text-start">
                  <bdi>{cleanPharmacyDisplayName(activePharmacy.name, activePharmacy.isDemo, locale)}</bdi>
                </h1>
                <p className="text-xs text-ps-muted font-semibold mt-0.5">
                  {t(
                    locale,
                    'الوردية مقفلة — اختر حسابك وأدخل رمز الـ PIN',
                    'Shift locked — select your account & enter PIN'
                  )}
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                if (!selectedSwitchUser && defaultId) {
                  e.preventDefault();
                  setUnlocking(true);
                  void switchActiveUser(defaultId, pinInput)
                    .then(() => setPinInput(''))
                    .catch((err) =>
                      showToast(
                        err instanceof Error
                          ? err.message
                          : t(locale, 'رمز PIN غير صحيح', 'Invalid PIN'),
                        'error'
                      )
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
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-start transition-colors ${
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
                        <div className="text-xs text-ps-muted font-semibold">
                          {roleLabel(u.role)}
                        </div>
                      </div>
                      {activePharmacy.isDemo && u.pinCode && (
                        <span className="ps-stamp shrink-0">PIN: {u.pinCode}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="lock-pin-input"
                  className="block text-xs font-extrabold text-ps-navy mb-1.5"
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
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t(locale, 'تسجيل خروج من الصيدلية', 'Sign out of pharmacy')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-ps-ground text-ps-navy">
      {/* Committed Deep Navy Operational Masthead + Coated-Board Dosage-Band Tab Rail */}
      <div className="sticky top-0 z-30 shadow-ps-card">
        <header className="bg-ps-dark text-white px-2.5 sm:px-5 py-2 border-b border-slate-800">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
            {/* Start: Brand Wordmark / Mark + Active Pharmacy & Staff Switcher */}
            <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className="flex items-center shrink-0 focus:outline-none rounded-md"
                title={t(locale, 'العودة إلى نقطة البيع', 'Back to POS')}
              >
                <img
                  src="/brand/logo-wordmark-dark.png"
                  alt="PharmaSwitch"
                  className="hidden sm:block h-8 w-auto object-contain"
                />
                <span className="sm:hidden w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center p-1">
                  <img
                    src="/brand/logo-mark.png"
                    alt="PharmaSwitch"
                    className="w-full h-full object-contain"
                  />
                </span>
              </button>

              <span className="hidden sm:block h-6 w-px bg-slate-700 shrink-0" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h1
                    dir="auto"
                    className="font-extrabold text-xs sm:text-sm text-white truncate"
                  >
                    {cleanPharmacyDisplayName(activePharmacy?.name, activePharmacy?.isDemo, locale)}
                  </h1>
                  {activePharmacy?.isDemo && (
                    <span className="px-1.5 py-0.5 text-[10px] font-extrabold rounded bg-amber-400 text-ps-dark shrink-0 leading-none">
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
                    className="inline-flex items-center gap-1 text-[11px] text-brand-300 hover:text-brand-200 font-bold max-w-full leading-tight mt-0.5"
                  >
                    <UserCheck className="w-3 h-3 shrink-0 text-brand-400" />
                    <span dir="auto" className="truncate">
                      {activeUser.name}
                    </span>
                    {cleanRoleSuffix(activeUser.name, roleLabel(activeUser.role)) && (
                      <span className="hidden md:inline text-slate-400 shrink-0">
                        ({roleLabel(activeUser.role)})
                      </span>
                    )}
                    <ChevronDown className="w-3 h-3 shrink-0 text-slate-400" />
                  </button>
                ) : activeUser ? (
                  <div className="inline-flex items-center gap-1 text-[11px] text-brand-300 font-bold max-w-full leading-tight mt-0.5">
                    <UserCheck className="w-3 h-3 shrink-0 text-brand-400" />
                    <span dir="auto" className="truncate">
                      {activeUser.name}
                    </span>
                    {cleanRoleSuffix(activeUser.name, roleLabel(activeUser.role)) && (
                      <span className="hidden md:inline text-slate-400 shrink-0">
                        ({roleLabel(activeUser.role)})
                      </span>
                    )}
                  </div>
                ) : null}
              </div>
            </div>

            {/* End: Language, Shift Lock, Install, Offline Test & Live Sync Status */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
                title={locale === 'ar' ? 'Switch to English (LTR)' : 'التبديل للعربية (RTL)'}
                aria-label={locale === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
                className="min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-extrabold flex items-center gap-1 transition-colors"
              >
                <Globe className="w-3.5 h-3.5 shrink-0 text-brand-400" />
                <span className="hidden sm:inline">{locale === 'ar' ? 'EN' : 'عربي'}</span>
              </button>

              {sessionMode === 'TERMINAL' && activeUser && (
                <button
                  type="button"
                  onClick={() => void lockCurrentShift()}
                  title={t(locale, 'قفل الوردية', 'Lock shift')}
                  aria-label={t(locale, 'قفل الوردية', 'Lock shift')}
                  className="min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-extrabold flex items-center transition-colors"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              {canInstallPwa && (
                <button
                  type="button"
                  onClick={() => void installPwa()}
                  className="hidden xl:inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-brand-600/20 hover:bg-brand-600/30 text-brand-200 border border-brand-500/40 text-xs font-extrabold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t(locale, 'تثبيت', 'Install')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleSimulatedOffline}
                title={
                  isSimulatedOffline
                    ? t(locale, 'إعادة الاتصال بالسحابة', 'Reconnect to cloud')
                    : t(locale, 'اختبر كفاءة البيع عند انقطاع الإنترنت', 'Test offline sales mode')
                }
                aria-label={
                  isSimulatedOffline
                    ? t(locale, 'إعادة الاتصال', 'Reconnect')
                    : t(locale, 'جرّب قطع النت', 'Simulate offline')
                }
                className={`hidden sm:flex min-h-[36px] px-2.5 rounded-lg text-xs font-extrabold border transition-colors items-center gap-1.5 ${
                  isSimulatedOffline
                    ? 'bg-amber-400 text-ps-dark border-amber-500'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700'
                }`}
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">
                  {isSimulatedOffline
                    ? t(locale, 'إعادة الاتصال', 'Reconnect')
                    : t(locale, 'جرّب أوفلاين', 'Go Offline')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void triggerSyncNow()}
                title={t(locale, 'اضغط للمزامنة الفورية مع السحابة', 'Sync now with cloud')}
                className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-extrabold border flex items-center gap-1.5 transition-colors ps-num ${
                  !isOnline
                    ? 'bg-amber-950/80 text-amber-200 border-amber-600/70'
                    : pendingSyncCount > 0 || isSyncing
                      ? 'bg-sky-950/80 text-sky-200 border-sky-500/60'
                      : 'bg-emerald-950/70 text-emerald-200 border-emerald-500/50 hover:bg-emerald-900/70'
                }`}
              >
                {isSyncing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" />
                ) : isOnline ? (
                  <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}

                <span className="whitespace-nowrap">
                  {!isOnline ? (
                    pendingSyncCount > 0 ? (
                      <>
                        <span>{t(locale, 'أوفلاين', 'Offline')}</span>
                        <span className="sm:hidden"> ({pendingSyncCount})</span>
                        <span className="hidden sm:inline">
                          {' '}
                          ({pendingSyncCount} {t(locale, 'معلق', 'pending')})
                        </span>
                      </>
                    ) : (
                      <span>{t(locale, 'أوفلاين', 'Offline')}</span>
                    )
                  ) : isSyncing ? (
                    t(locale, 'مزامنة...', 'Syncing...')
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

        {/* Desktop & Tablet Dosage-Band Tab Rail */}
        <nav
          aria-label={t(locale, 'القائمة الرئيسية', 'Main menu')}
          className="hidden md:block bg-white border-b border-ps-border"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-5 flex items-center justify-between gap-4">
            <div className="flex items-stretch gap-1 overflow-x-auto no-scrollbar">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative min-h-[48px] px-3.5 lg:px-4 flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap transition-colors ${
                      active
                        ? 'font-extrabold text-brand-800 bg-brand-50/55'
                        : 'font-bold text-ps-muted hover:text-ps-navy hover:bg-ps-recessed'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-brand-600' : 'text-slate-400'
                      }`}
                    />
                    <span>{locale === 'en' ? item.labelEn : item.labelAr}</span>
                    {active && (
                      <span
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-brand-600"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="hidden xl:flex items-center gap-3 text-[11px] text-ps-muted font-semibold shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <kbd className="ps-stamp">F2</kbd>
                <span>{t(locale, 'بحث', 'Search')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <kbd className="ps-stamp">F9</kbd>
                <span>{t(locale, 'تحصيل نقدي', 'Cash')}</span>
              </span>
            </div>
          </div>
        </nav>
      </div>

      {/* Main Content */}
      <main className="flex-1 min-w-0 w-full pb-20 md:pb-8">{children}</main>

      {/* Mobile Thumb-Zone Bottom Navigation (<md) */}
      <nav
        aria-label={t(locale, 'التنقل السريع', 'Quick navigation')}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-ps-border safe-bottom shadow-[0_-2px_10px_rgba(11,17,32,0.06)]"
      >
        <div
          className="grid gap-0.5 px-1"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, visibleNavItems.length)}, minmax(0, 1fr))`,
          }}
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
                className={`relative flex flex-col items-center justify-center min-h-[54px] py-1.5 transition-colors ${
                  active
                    ? 'text-brand-800 font-extrabold bg-brand-50/50'
                    : 'text-ps-muted hover:text-ps-navy font-bold'
                }`}
              >
                {active && (
                  <span
                    className="absolute inset-x-2 top-0 h-[3px] bg-brand-600 rounded-b-sm"
                    aria-hidden="true"
                  />
                )}
                <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${active ? 'text-brand-600' : ''}`} />
                <span className="text-[10px] sm:text-[11px] mt-1 leading-tight truncate max-w-full px-0.5">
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
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border">
            <div className="bg-ps-dark text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-brand-400 shrink-0" />
                <h3 id="shift-switch-title" className="font-extrabold text-sm">
                  {t(locale, 'تبديل المستخدم / الوردية', 'Switch User / Shift')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowUserSwitcher(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full" />

            <form onSubmit={handleUserSwitch} className="p-5 safe-sheet-bottom sm:pb-5 space-y-4">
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
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-start transition-colors ${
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
                        <div className="text-xs text-ps-muted font-semibold">
                          {roleLabel(u.role)}
                        </div>
                      </div>
                      {activePharmacy?.isDemo && u.pinCode && (
                        <span className="ps-stamp shrink-0">PIN: {u.pinCode}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="shift-pin-input"
                  className="block text-xs font-extrabold text-ps-navy mb-1.5"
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
