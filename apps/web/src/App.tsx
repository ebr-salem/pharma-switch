import React from 'react';
import { AppProvider, useApp } from './presentation/context/AppContext';
import { AppShell } from './presentation/layout/AppShell';
import { OnboardingPage } from './presentation/pages/OnboardingPage';
import { PosPage } from './presentation/pages/PosPage';
import { PurchasesPage } from './presentation/pages/PurchasesPage';
import { InventoryPage } from './presentation/pages/InventoryPage';
import { DashboardPage } from './presentation/pages/DashboardPage';
import { SettingsAuditPage } from './presentation/pages/SettingsAuditPage';
import { t } from './presentation/i18n/teamTranslations';

const MainRouter: React.FC = () => {
  const { activePharmacy, activeTab, isBootstrapping, locale } = useApp();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-ps-ground px-4">
        <div className="ps-card w-full max-w-xs overflow-hidden">
          <div className="h-1.5 bg-brand-600 w-full" />
          <div className="p-6 flex flex-col items-center gap-4 text-center">
            <img
              src="/brand/logo-wordmark-light.png"
              alt="PharmaSwitch"
              className="h-9 w-auto object-contain"
            />
            <div className="space-y-1">
              <div className="text-sm font-extrabold text-ps-navy">
                {t(locale, 'جاري فتح الصيدلية...', 'Opening pharmacy...')}
              </div>
              <div className="text-xs font-semibold text-ps-muted">
                {t(locale, 'تجهيز قاعدة البيانات المحلية', 'Preparing local offline database')}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!activePharmacy) {
    return <OnboardingPage />;
  }

  return (
    <AppShell>
      {activeTab === 'pos' && <PosPage />}
      {activeTab === 'purchases' && <PurchasesPage />}
      {activeTab === 'inventory' && <InventoryPage />}
      {activeTab === 'dashboard' && <DashboardPage />}
      {activeTab === 'settings' && <SettingsAuditPage />}
    </AppShell>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
};

export default App;
