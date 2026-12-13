import React, { useState } from 'react';
import {
  BarChart3,
  Boxes,
  Cloud,
  CloudOff,
  Download,
  FilePlus2,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { getRoleLabelArabic } from '@pharma/shared-domain';
import { useApp, type NavTab } from '../context/AppContext';

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'pos', label: 'نقطة البيع (POS)', shortLabel: 'البيع', icon: ShoppingCart },
  { id: 'purchases', label: 'فواتير المشتريات', shortLabel: 'المشتريات', icon: FilePlus2 },
  { id: 'inventory', label: 'المخزون والجرد', shortLabel: 'المخزن', icon: Boxes },
  { id: 'dashboard', label: 'ملخص المالك اليومي', shortLabel: 'الملخص', icon: BarChart3 },
  { id: 'settings', label: 'الإدارة والأمان', shortLabel: 'الإدارة', icon: ShieldCheck },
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
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Bar: Pharmacy Identity + Offline/Sync Indicator + Quick Staff Switch */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-5 py-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Right: Pharmacy & Active Staff */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center font-extrabold text-base shrink-0 shadow-sm">
              ص
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                  {activePharmacy?.name}
                </h1>
                {activePharmacy?.isDemo && (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 shrink-0">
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
                  className="flex items-center gap-1 text-xs text-teal-700 hover:text-teal-900 font-semibold"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span className="truncate">{activeUser.name}</span>
                  <span className="text-slate-400">• تبديل</span>
                </button>
              )}
            </div>
          </div>

          {/* Left: Sync Status Pill + Simulate Offline Button + Install PWA */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {canInstallPwa && (
              <button
                type="button"
                onClick={() => void installPwa()}
                className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold hover:bg-teal-100"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت التطبيق</span>
              </button>
            )}

            {/* 1-Tap Offline Simulation Toggle for Client Testing */}
            <button
              type="button"
              onClick={toggleSimulatedOffline}
              title="اختبر كفاءة البيع عند انقطاع الإنترنت في الصيدلية"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${
                isSimulatedOffline
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {isSimulatedOffline ? 'إعادة الاتصال' : 'جرّب قطع النت'}
              </span>
            </button>

            {/* Live Connection & Sync Queue Status Pill */}
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                !isOnline
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : pendingSyncCount > 0 || isSyncing
                    ? 'bg-sky-50 text-sky-900 border-sky-300'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-600" />
              ) : isOnline ? (
                <Cloud className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-amber-600" />
              )}

              <span>
                {!isOnline
                  ? pendingSyncCount > 0
                    ? `أوفلاين (${pendingSyncCount} بالانتظار)`
                    : 'أوفلاين (جاهز للبيع)'
                  : isSyncing
                    ? 'جاري المزامنة...'
                    : pendingSyncCount > 0
                      ? `مزامنة (${pendingSyncCount})`
                      : 'متزامن'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout: Desktop Right Sidebar + Content Area */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:flex flex-col w-60 shrink-0 p-4 border-l border-slate-200 bg-white/60">
          <nav className="space-y-1.5 sticky top-20">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold transition-all ${
                    active
                      ? 'bg-teal-700 text-white shadow-md shadow-teal-700/20'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Page Content */}
        <main className="flex-1 min-w-0 pb-24 lg:pb-8">{children}</main>
      </div>

      {/* Mobile Thumb-Friendly Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-bottom">
        <div className="grid grid-cols-5 px-1 pt-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition-colors ${
                  active ? 'text-teal-700 font-extrabold' : 'text-slate-500 font-medium'
                }`}
              >
                <div
                  className={`px-3 py-1 rounded-full transition-colors ${
                    active ? 'bg-teal-100 text-teal-800' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[11px] mt-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quick Staff / Shift PIN Switcher Modal */}
      {showUserSwitcher && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-extrabold text-base text-slate-900">تبديل المستخدم / الوردية</h3>
              <button
                type="button"
                onClick={() => setShowUserSwitcher(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUserSwitch} className="space-y-3">
              <div className="space-y-1.5">
                {pharmacyUsers
                  .filter((u) => u.active)
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedSwitchUser(u.id);
                        if (activePharmacy?.isDemo) {
                          setPinInput(u.pinCode);
                        }
                      }}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-right transition-all ${
                        selectedSwitchUser === u.id
                          ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-bold">{u.name}</div>
                        <div className="text-xs text-slate-500">{getRoleLabelArabic(u.role)}</div>
                      </div>
                      {activePharmacy?.isDemo && (
                        <span className="text-[11px] font-mono bg-slate-100 px-2 py-0.5 rounded-md text-slate-600">
                          PIN: {u.pinCode}
                        </span>
                      )}
                    </button>
                  ))}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رمز الدخول السريع (PIN)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="أدخل رمز الـ PIN (مثلاً 1111)"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-center tracking-widest font-bold text-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-md"
              >
                تأكيد التبديل
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
