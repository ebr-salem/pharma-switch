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
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
} from 'lucide-react';
import { getRoleLabelArabic, getRoleLabelEnglish, isMemberActive } from '@pharma/shared-domain';
import { canAccessNavTab, useApp, type NavTab } from '../context/AppContext';
import { cleanPharmacyDisplayName, cleanRoleSuffix, t } from '../i18n/teamTranslations';
import { ActionTooltip } from '../components/ActionControls';
import { Badge, Button, Modal, TextField } from '../components/ui';

const NAV_ITEMS: {
  id: NavTab;
  labelAr: string;
  labelEn: string;
  shortAr: string;
  shortEn: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'pos',
    labelAr: 'نقطة البيع',
    labelEn: 'POS',
    shortAr: 'البيع',
    shortEn: 'POS',
    icon: ShoppingCart,
  },
  {
    id: 'inventory',
    labelAr: 'المخزون',
    labelEn: 'Inventory',
    shortAr: 'المخزن',
    shortEn: 'Stock',
    icon: Boxes,
  },
  {
    id: 'purchases',
    labelAr: 'المشتريات',
    labelEn: 'Purchases',
    shortAr: 'المشتريات',
    shortEn: 'Buy',
    icon: FilePlus2,
  },
  {
    id: 'dashboard',
    labelAr: 'الملخص',
    labelEn: 'Summary',
    shortAr: 'الملخص',
    shortEn: 'Report',
    icon: BarChart3,
  },
  {
    id: 'settings',
    labelAr: 'الإدارة',
    labelEn: 'Admin',
    shortAr: 'الإدارة',
    shortEn: 'Admin',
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
    isOnline,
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

  // Shift Lock Screen — calm centered sheet on warm limestone canvas
  if (activePharmacy && !activeUser) {
    const defaultId = selectedSwitchUser || activeMembers[0]?.id || '';
    return (
      <div className="min-h-screen bg-bg text-ink-primary flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md space-y-6">
          <div className="flex justify-center">
            <img
              src="/brand/logo-wordmark-light.png"
              alt="PharmaSwitch"
              className="h-8 w-auto object-contain"
            />
          </div>

          <div className="bg-surface border border-border rounded-[10px] shadow-ps-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-start gap-3">
              <Lock className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="font-semibold text-base text-ink-primary truncate text-start">
                  <bdi>{cleanPharmacyDisplayName(activePharmacy.name, activePharmacy.isDemo, locale)}</bdi>
                </h1>
                <p className="text-[13px] text-ink-muted mt-0.5">
                  {t(
                    locale,
                    'الوردية مقفلة — اختر حسابك وأدخل رمز PIN',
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
              className="p-5 space-y-5"
            >
              <div className="border border-border rounded-lg overflow-hidden divide-y divide-border max-h-60 overflow-y-auto">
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
                      className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 text-start transition-colors ${
                        isSelected ? 'bg-primary-soft' : 'bg-surface hover:bg-subtle/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink-primary flex items-center gap-1.5">
                          <span className="truncate">{u.name}</span>
                          {isSelected && <Check className="w-4 h-4 text-primary shrink-0" />}
                        </div>
                        <div className="text-xs text-ink-muted">{roleLabel(u.role)}</div>
                      </div>
                      {activePharmacy.isDemo && u.pinCode && (
                        <span className="ps-stamp shrink-0">PIN: {u.pinCode}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <TextField
                id="lock-pin-input"
                label={t(locale, 'رمز الدخول السريع (PIN)', 'Quick Shift PIN')}
                type="password"
                inputMode="numeric"
                dir="ltr"
                maxLength={6}
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••"
                className="text-center tracking-[0.35em] font-semibold text-lg ps-num"
              />

              <div className="space-y-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={unlocking}
                  disabled={activeMembers.length === 0}
                >
                  {unlocking
                    ? t(locale, 'جاري الفتح...', 'Unlocking...')
                    : t(locale, 'فتح الوردية', 'Unlock Shift')}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  fullWidth
                  icon={<LogOut className="w-4 h-4" />}
                  onClick={() => void logoutPharmacy()}
                  className="text-danger hover:bg-danger-soft hover:text-danger"
                >
                  {t(locale, 'تسجيل خروج من الصيدلية', 'Sign out of pharmacy')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const syncToneClass = !isOnline
    ? 'text-warning'
    : pendingSyncCount > 0 || isSyncing
      ? 'text-info'
      : 'text-success';

  const syncDotClass = !isOnline
    ? 'bg-warning'
    : pendingSyncCount > 0 || isSyncing
      ? 'bg-info'
      : 'bg-success';

  return (
    <div className="min-h-screen flex flex-col bg-bg text-ink-primary">
      {/* Unified Light Single-Tier Top Navigation Bar (60px md+, 52px mobile) */}
      <header
        data-ps-sticky-header="true"
        className="sticky top-0 z-30 bg-surface border-b border-border"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-[52px] md:h-[60px] flex items-center justify-between gap-2 md:gap-4">
          {/* Start: Logo + Pharmacy Name */}
          <div className="flex items-center gap-2.5 min-w-0">
            <ActionTooltip
              label={t(locale, 'العودة إلى نقطة البيع', 'Back to POS')}
              placement="bottom"
            >
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                aria-label={t(locale, 'العودة إلى نقطة البيع', 'Back to POS')}
                className="flex items-center shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/25"
              >
                <img
                  src="/brand/logo-wordmark-light.png"
                  alt="PharmaSwitch"
                  className="hidden sm:block h-7 w-auto object-contain"
                />
                <img
                  src="/brand/logo-mark.png"
                  alt="PharmaSwitch"
                  className="sm:hidden h-7 w-7 object-contain"
                />
              </button>
            </ActionTooltip>

            <span className="hidden sm:block h-5 w-px bg-border shrink-0" aria-hidden="true" />

            <div className="min-w-0 flex items-center gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h1
                    dir="auto"
                    className="font-semibold text-[13px] sm:text-sm text-ink-primary truncate leading-tight"
                  >
                    {cleanPharmacyDisplayName(activePharmacy?.name, activePharmacy?.isDemo, locale)}
                  </h1>
                  {activePharmacy?.isDemo && (
                    <Badge tone="warning" className="hidden sm:inline-flex shrink-0">
                      {t(locale, 'تجريبي', 'Demo')}
                    </Badge>
                  )}
                </div>

                {/* Mobile active user trigger */}
                {activeUser && sessionMode === 'TERMINAL' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSwitchUser(activeUser.id);
                      setPinInput('');
                      setShowUserSwitcher(true);
                    }}
                    className="md:hidden inline-flex items-center gap-1 text-xs text-ink-muted hover:text-primary max-w-full leading-tight"
                  >
                    <span dir="auto" className="truncate">
                      {activeUser.name}
                    </span>
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  </button>
                ) : activeUser ? (
                  <div className="md:hidden text-xs text-ink-muted truncate leading-tight">
                    <span dir="auto">{activeUser.name}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Center: Inline Navigation Tabs (md+) */}
          <nav
            aria-label={t(locale, 'القائمة الرئيسية', 'Main menu')}
            className="hidden md:flex items-stretch self-stretch gap-1 overflow-x-auto no-scrollbar"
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
                  className={`relative px-3 lg:px-3.5 flex items-center gap-1.5 text-sm whitespace-nowrap transition-colors duration-150 ${
                    active
                      ? 'font-semibold text-primary'
                      : 'font-medium text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-primary' : 'text-ink-muted'}`}
                    aria-hidden="true"
                  />
                  <span>{locale === 'en' ? item.labelEn : item.labelAr}</span>
                  {active && (
                    <span
                      className="absolute inset-x-1.5 bottom-0 h-[2px] bg-primary rounded-t-sm"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* End: Quiet Sync Indicator, Staff Switcher (md+), Lock, Install */}
          <div className="flex items-center gap-1.5 shrink-0">
            {canInstallPwa && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void installPwa()}
                icon={<Download className="w-3.5 h-3.5" />}
                className="hidden xl:inline-flex"
              >
                {t(locale, 'تثبيت', 'Install')}
              </Button>
            )}

            {/* Quiet Sync Status */}
            <ActionTooltip
              label={t(locale, 'اضغط للمزامنة الفورية مع السحابة', 'Sync now with cloud')}
              placement="bottom"
            >
              <button
                type="button"
                onClick={() => void triggerSyncNow()}
                className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg border border-transparent hover:border-border hover:bg-subtle text-xs font-medium inline-flex items-center gap-1.5 transition-colors ps-num ${syncToneClass}`}
              >
                {isSyncing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : isOnline ? (
                  <Cloud className="w-3.5 h-3.5 shrink-0 hidden sm:block" aria-hidden="true" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span
                  className={`w-2 h-2 rounded-full shrink-0 sm:hidden ${syncDotClass}`}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">
                  {!isOnline ? (
                    pendingSyncCount > 0 ? (
                      <>
                        <span>{t(locale, 'أوفلاين', 'Offline')}</span>
                        <span> ({pendingSyncCount})</span>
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
            </ActionTooltip>

            {/* Desktop Staff Switcher */}
            {activeUser && sessionMode === 'TERMINAL' ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedSwitchUser(activeUser.id);
                  setPinInput('');
                  setShowUserSwitcher(true);
                }}
                className="hidden md:inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg border border-border bg-surface hover:bg-subtle text-xs font-medium text-ink-primary transition-colors max-w-[160px]"
              >
                <UserCheck className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <span dir="auto" className="truncate">
                  {activeUser.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
              </button>
            ) : activeUser ? (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2 text-xs font-medium text-ink-secondary max-w-[150px]">
                <UserCheck className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <span dir="auto" className="truncate">
                  {activeUser.name}
                </span>
                {cleanRoleSuffix(activeUser.name, roleLabel(activeUser.role)) && (
                  <span className="sr-only">({roleLabel(activeUser.role)})</span>
                )}
              </span>
            ) : null}

            {sessionMode === 'TERMINAL' && activeUser && (
              <ActionTooltip label={t(locale, 'قفل الوردية', 'Lock shift')} placement="bottom">
                <button
                  type="button"
                  onClick={() => void lockCurrentShift()}
                  aria-label={t(locale, 'قفل الوردية', 'Lock shift')}
                  data-testid="masthead-lock-btn"
                  className="w-9 h-9 rounded-lg border border-border bg-surface hover:bg-subtle text-ink-secondary hover:text-ink-primary inline-flex items-center justify-center transition-colors"
                >
                  <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </ActionTooltip>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 w-full pb-20 md:pb-8">{children}</main>

      {/* Mobile Thumb-Zone Bottom Navigation (<md) */}
      <nav
        aria-label={t(locale, 'التنقل السريع', 'Quick navigation')}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-border safe-bottom"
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
                className={`relative flex flex-col items-center justify-center min-h-[58px] py-1.5 transition-colors ${
                  active
                    ? 'text-primary font-semibold'
                    : 'text-ink-muted hover:text-ink-primary font-medium'
                }`}
              >
                {active && (
                  <span
                    className="absolute inset-x-3 top-0 h-[2px] bg-primary rounded-b-sm"
                    aria-hidden="true"
                  />
                )}
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-xs mt-0.5 leading-tight truncate max-w-full px-0.5">
                  {locale === 'en' ? item.shortEn : item.shortAr}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quick Staff / Shift PIN Switcher Modal (TERMINAL mode only) */}
      <Modal
        isOpen={Boolean(showUserSwitcher && sessionMode === 'TERMINAL')}
        onClose={() => setShowUserSwitcher(false)}
        title={t(locale, 'تبديل المستخدم / الوردية', 'Switch User / Shift')}
        subtitle={t(locale, 'اختر الحساب وأدخل رمز PIN للمتابعة', 'Select an account and enter PIN')}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="sm"
      >
        <form onSubmit={handleUserSwitch} className="space-y-4">
          <div className="border border-border rounded-lg overflow-hidden divide-y divide-border max-h-56 overflow-y-auto">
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
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-start transition-colors ${
                    isSelected ? 'bg-primary-soft' : 'bg-surface hover:bg-subtle/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-primary flex items-center gap-1.5">
                      <span className="truncate">{u.name}</span>
                      {isSelected && <Check className="w-4 h-4 text-primary shrink-0" />}
                    </div>
                    <div className="text-xs text-ink-muted">{roleLabel(u.role)}</div>
                  </div>
                  {activePharmacy?.isDemo && u.pinCode && (
                    <span className="ps-stamp shrink-0">PIN: {u.pinCode}</span>
                  )}
                </button>
              );
            })}
          </div>

          <TextField
            id="shift-pin-input"
            label={t(locale, 'رمز الدخول السريع (PIN)', 'Quick Shift PIN')}
            type="password"
            inputMode="numeric"
            dir="ltr"
            maxLength={6}
            required
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="••••"
            className="text-center tracking-[0.35em] font-semibold text-lg ps-num"
          />

          <Button type="submit" variant="primary" size="md" fullWidth loading={unlocking}>
            {unlocking
              ? t(locale, 'جاري التحقق...', 'Verifying...')
              : t(locale, 'تأكيد التبديل', 'Confirm Switch')}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
