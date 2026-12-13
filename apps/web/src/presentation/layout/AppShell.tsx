import React, { useState } from 'react';
import {
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  FilePlus2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { getRoleLabelArabic } from '@pharma/shared-domain';
import { useApp, type NavTab } from '../context/AppContext';

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  shortLabel: string;
  hint: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'pos',
    label: 'نقطة البيع (POS)',
    shortLabel: 'البيع',
    hint: 'كاشير سريع وتجزئة',
    icon: ShoppingCart,
  },
  {
    id: 'purchases',
    label: 'فواتير المشتريات',
    shortLabel: 'المشتريات',
    hint: 'موردين وبونص ومديونيات',
    icon: FilePlus2,
  },
  {
    id: 'inventory',
    label: 'المخزون والجرد',
    shortLabel: 'المخزن',
    hint: 'أرصدة وصلاحيات وتسوية',
    icon: Boxes,
  },
  {
    id: 'dashboard',
    label: 'ملخص المالك اليومي',
    shortLabel: 'الملخص',
    hint: 'المبيعات والربح والتنبيهات',
    icon: BarChart3,
  },
  {
    id: 'settings',
    label: 'الإدارة والأمان',
    shortLabel: 'الإدارة',
    hint: 'الورديات والنسخ والسجل',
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
    isOnline,
    isSimulatedOffline,
    toggleSimulatedOffline,
    pendingSyncCount,
    isSyncing,
    triggerSyncNow,
    switchActiveUser,
    canInstallPwa,
    installPwa,
    showToast,
  } = useApp();

  const [showUserSwitcher, setShowUserSwitcher] = useState(false);
  const [selectedSwitchUser, setSelectedSwitchUser] = useState<string>('');
  const [pinInput, setPinInput] = useState('');

  const handleUserSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await switchActiveUser(selectedSwitchUser, pinInput);
      setShowUserSwitcher(false);
      setPinInput('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'رمز PIN غير صحيح', 'error');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-ps-ground text-ps-navy">
      {/* Sticky Operational Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-ps-border px-2.5 sm:px-5 py-2">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Right (RTL Start): Brand Mark + Active Pharmacy & Staff Switcher */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-ps-recessed border border-ps-border flex items-center justify-center p-1.5 shrink-0 hover:border-brand-400 transition-colors"
              title="العودة إلى نقطة البيع"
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
                    تجريبي
                  </span>
                )}
              </div>

              {activeUser && (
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
                    ({getRoleLabelArabic(activeUser.role)})
                  </span>
                  <span className="text-slate-500 inline-flex items-center gap-0.5 shrink-0">
                    <span>• تبديل</span>
                    <ChevronDown className="w-3 h-3" />
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Left (RTL End): PWA Install + Offline Simulator + Live Sync Pill */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {canInstallPwa && (
              <button
                type="button"
                onClick={() => void installPwa()}
                className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-brand-50 text-brand-800 border border-brand-200 text-xs font-extrabold hover:bg-brand-100 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت التطبيق</span>
              </button>
            )}

            {/* 1-Tap Offline Simulation Toggle */}
            <button
              type="button"
              onClick={toggleSimulatedOffline}
              title={
                isSimulatedOffline
                  ? 'إعادة الاتصال بالسحابة'
                  : 'اختبر كفاءة البيع عند انقطاع الإنترنت في الصيدلية'
              }
              aria-label={isSimulatedOffline ? 'إعادة الاتصال' : 'جرّب قطع النت'}
              className={`min-h-[38px] px-2 sm:px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors flex items-center gap-1.5 ${
                isSimulatedOffline
                  ? 'bg-amber-500 text-ps-dark border-amber-600 shadow-sm'
                  : 'bg-ps-recessed text-slate-700 border-ps-border hover:bg-slate-100'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">
                {isSimulatedOffline ? 'إعادة الاتصال' : 'جرّب قطع النت'}
              </span>
            </button>

            {/* Live Connection & Sync Queue Status Pill */}
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              title="اضغط للمزامنة الفورية مع السحابة"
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
                      <span>أوفلاين</span>
                      <span className="hidden sm:inline"> ({pendingSyncCount} بالانتظار)</span>
                      <span className="sm:hidden"> ({pendingSyncCount})</span>
                    </>
                  ) : (
                    <>
                      <span>أوفلاين</span>
                      <span className="hidden sm:inline"> (جاهز للبيع)</span>
                    </>
                  )
                ) : isSyncing ? (
                  'جاري المزامنة...'
                ) : pendingSyncCount > 0 ? (
                  `مزامنة (${pendingSyncCount})`
                ) : (
                  'متزامن'
                )}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace: Desktop Right Sidebar + Main Content */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 p-4 border-l border-ps-border bg-white">
          <div className="sticky top-20 flex flex-col gap-5">
            {/* Official PharmaSwitch Horizontal Wordmark */}
            <div className="px-2 pt-1 pb-3 border-b border-ps-border flex items-center justify-between">
              <img
                src="/brand/logo-wordmark-light.png"
                alt="PharmaSwitch"
                className="h-9 w-auto object-contain"
              />
            </div>

            <nav aria-label="القائمة الرئيسية" className="space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-right transition-colors duration-150 ${
                      active
                        ? 'bg-ps-dark text-white shadow-sm'
                        : 'text-slate-700 hover:bg-ps-recessed hover:text-ps-navy'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        active
                          ? 'bg-brand-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold leading-tight truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-[11px] font-medium truncate mt-0.5 ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {item.hint}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>

            {/* Practical Cashier Shortcuts Hint on Desktop */}
            <div className="rounded-xl bg-ps-recessed border border-ps-border p-3 space-y-1.5 text-[11px] text-slate-600">
              <div className="font-extrabold text-ps-navy">اختصارات الكاشير السريعة</div>
              <div className="flex items-center justify-between">
                <span>تركيز البحث / الباركود</span>
                <kbd className="ps-code px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-bold text-ps-navy">
                  F2
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>تحصيل نقدي فوري</span>
                <kbd className="ps-code px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-bold text-ps-navy">
                  F9
                </kbd>
              </div>
            </div>
          </div>
        </aside>

        {/* Page Content */}
        <main className="flex-1 min-w-0 pb-24 lg:pb-10">{children}</main>
      </div>

      {/* Mobile & Tablet Thumb-Friendly Bottom Navigation */}
      <nav
        aria-label="التنقل السريع"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-ps-border safe-bottom shadow-[0_-2px_10px_rgba(15,23,42,0.05)]"
      >
        <div className="grid grid-cols-5 gap-0.5 px-1 pt-1">
          {NAV_ITEMS.map((item) => {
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
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quick Staff / Shift PIN Switcher Modal */}
      {showUserSwitcher && (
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
                  تبديل المستخدم / الوردية
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowUserSwitcher(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUserSwitch} className="space-y-4">
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {pharmacyUsers
                  .filter((u) => u.active)
                  .map((u) => {
                    const isSelected = selectedSwitchUser === u.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedSwitchUser(u.id);
                          if (activePharmacy?.isDemo) {
                            setPinInput(u.pinCode);
                          }
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-right transition-colors ${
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
                            {getRoleLabelArabic(u.role)}
                          </div>
                        </div>
                        {activePharmacy?.isDemo && (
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
                  رمز الدخول السريع (PIN)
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

              <button type="submit" className="ps-btn-primary w-full py-3">
                تأكيد التبديل
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
