import React from 'react';
import { AppProvider, useApp } from './presentation/context/AppContext';
import { AppShell } from './presentation/layout/AppShell';
import { OnboardingPage } from './presentation/pages/OnboardingPage';
import { PosPage } from './presentation/pages/PosPage';
import { PurchasesPage } from './presentation/pages/PurchasesPage';
import { InventoryPage } from './presentation/pages/InventoryPage';
import { DashboardPage } from './presentation/pages/DashboardPage';
import { SettingsAuditPage } from './presentation/pages/SettingsAuditPage';
import { Loader2 } from 'lucide-react';
import { t } from './presentation/i18n/teamTranslations';

const MainRouter: React.FC = () => {
  const { activePharmacy, activeTab, isBootstrapping, locale } = useApp();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-bg px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <img
            src="/brand/logo-wordmark-light.png"
            alt="PharmaSwitch"
            className="h-9 w-auto object-contain"
          />
          <div className="flex items-center gap-2 text-sm font-medium text-ink-secondary">
            <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" aria-hidden="true" />
            <span>{t(locale, 'جاري فتح الصيدلية...', 'Opening pharmacy...')}</span>
          </div>
          <p className="text-xs text-ink-muted">
            {t(locale, 'تجهيز قاعدة البيانات المحلية', 'Preparing local offline database')}
          </p>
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
