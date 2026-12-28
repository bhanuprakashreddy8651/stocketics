import React from 'react';
import { AppProvider, useApp } from './state/store';
import { Sidebar } from './components/common/Sidebar';
import { Header } from './components/common/Header';
import { CommandPalette } from './components/common/CommandPalette';
import { ToastContainer } from './components/common/ToastContainer';
import { HRDashboard } from './components/hr/HRDashboard';
import { ManagerDashboard } from './components/manager/ManagerDashboard';
import { EmployeeDashboard } from './components/employee/EmployeeDashboard';
import { TeamLeaderDashboard } from './components/teamlead/TeamLeaderDashboard';
import { AdminDashboard, AdminHeader } from './components/admin/AdminDashboard';
import { PeopleAccess } from './components/admin/PeopleAccess';
import { ClientSearchAlertPopup } from './components/common/ClientSearchAlertPopup';
import { BirthdayCelebrationPopup } from './components/common/BirthdayCelebrationPopup';
import { LeadCallbackReminder } from './components/common/LeadCallbackReminder';
import { LeadRequestAlerts } from './workflows/leadPool/LeadRequestAlerts';

import { LoginPortal } from './components/auth/LoginPortal';
import { ErrorBoundary } from './components/common/ErrorBoundary';

import { ConfigProvider } from './state/configContext';

const MainContent: React.FC = () => {
  const { role, isAuthenticated, authReady, passwordRecovery, databaseStatus, retryDatabase, logout, activeTab } = useApp();

  // Ensure user and staff always land on the top of the dashboard and every view
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const mainWrapper = document.querySelector('.main-wrapper');
      if (mainWrapper) mainWrapper.scrollTop = 0;
      const pageWrapper = document.querySelector('.page-content-wrapper');
      if (pageWrapper) pageWrapper.scrollTop = 0;
    }
  }, [isAuthenticated, role, activeTab]);

  if (!authReady) {
    return <div role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>Restoring secure session…</div>;
  }

  if (!isAuthenticated || passwordRecovery) {
    return (
      <>
        <LoginPortal />
        <ToastContainer />
      </>
    );
  }

  if (databaseStatus === 'checking' && role !== 'admin') {
    return <div role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>Loading your authorized records…</div>;
  }

  if (databaseStatus === 'offline' && role !== 'admin') {
    return <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', gap: 12, padding: 24, textAlign: 'center' }}>
      <strong>Your records could not be loaded.</strong>
      <span>Reconnect to the database before continuing.</span>
      <div><button className="btn btn-primary" onClick={retryDatabase}>Retry</button> <button className="btn btn-secondary" onClick={logout}>Sign out</button></div>
    </main>;
  }

  return (
    <div className="app-container">
      {/* Collapsible Left Sidebar */}
      <Sidebar />

      {/* Main Content View Engine */}
      <div className="main-wrapper">
        {role === 'admin' ? <AdminHeader /> : <Header />}
        
        <main className="page-content-wrapper">
          <ErrorBoundary>
            {role === 'admin' && (activeTab === 'people-access' ? <PeopleAccess /> : <AdminDashboard />)}
            {role === 'hr' && (activeTab === 'staff-invitations' ? <PeopleAccess staffOnly /> : <HRDashboard />)}
            {role === 'manager' && <ManagerDashboard />}
            {role === 'team_leader' && <TeamLeaderDashboard />}
            {role === 'employee' && <EmployeeDashboard />}
          </ErrorBoundary>
        </main>
      </div>

      {/* Overlays */}
      <CommandPalette />
      <ToastContainer />
      <ClientSearchAlertPopup />
      <BirthdayCelebrationPopup />
      <LeadCallbackReminder />
      {role !== 'admin' && <LeadRequestAlerts />}
    </div>
  );
};

export function App() {

  return (
    <AppProvider>
      <ConfigProvider>
        <MainContent />
      </ConfigProvider>
    </AppProvider>
  );
}

export default App;
