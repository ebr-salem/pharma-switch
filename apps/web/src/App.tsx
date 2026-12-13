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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-teal-800 font-bold">
        جاري فتح الصيدلية...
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
