import React from 'react';
import { AppProvider, useApp } from './presentation/context/AppContext';
import { AppShell } from './presentation/layout/AppShell';
import { OnboardingPage } from './presentation/pages/OnboardingPage';
import { PosPage } from './presentation/pages/PosPage';
import { PurchasesPage } from './presentation/pages/PurchasesPage';
import { InventoryPage } from './presentation/pages/InventoryPage';
import { DashboardPage } from './presentation/pages/DashboardPage';
import { SettingsAuditPage } from './presentation/pages/SettingsAuditPage';

const MainRouter: React.FC = () => {
  const { activePharmacy, activeTab, isBootstrapping } = useApp();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-ps-ground px-4">
        <div className="w-16 h-16 rounded-2xl bg-white border border-ps-border shadow-ps-elevated flex items-center justify-center p-2.5">
          <img
            src="/brand/logo-mark.png"
            alt="PharmaSwitch"
            className="w-full h-full object-contain"
          />
        </div>
        <div className="text-center space-y-1">
          <div className="text-sm font-extrabold text-ps-navy">جاري فتح الصيدلية...</div>
          <div className="text-xs font-semibold text-ps-muted">تجهيز قاعدة البيانات المحلية</div>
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
