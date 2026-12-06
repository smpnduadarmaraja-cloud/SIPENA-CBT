import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './lib/authContext.tsx';
import { apiFetch } from './lib/api.ts';
import { SchoolCrest, ToastProvider } from './components/ui/Common.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { Layout, NAV_ITEMS, type NavKey } from './components/Layout.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { MasterDataView } from './components/views/MasterDataView.tsx';
import { QuestionBankView } from './components/views/QuestionBankView.tsx';
import { BlueprintView } from './components/views/BlueprintView.tsx';
import { AssessmentsView } from './components/views/AssessmentsView.tsx';
import { SchedulesView } from './components/views/SchedulesView.tsx';
import { ExecutionView } from './components/views/ExecutionView.tsx';
import { CbtExamRoom } from './components/views/CbtExamRoom.tsx';
import { GradingView } from './components/views/GradingView.tsx';
import { ResultsView } from './components/views/ResultsView.tsx';
import { AnalyticsView } from './components/views/AnalyticsView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';

const AuthenticatedApp: React.FC = () => {
  const { user, school, loading } = useAuth();
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [activePeriodLabel, setActivePeriodLabel] = useState<string>('');
  const [activeCbtSessionId, setActiveCbtSessionId] = useState<number | null>(null);
  const [monitoringAssessmentId, setMonitoringAssessmentId] = useState<number | null>(null);

  const refreshActivePeriod = useCallback(async () => {
    if (!user) return;
    try {
      const dash = await apiFetch<{
        activeYear?: string | null;
        activeSemester?: string | null;
      }>('/api/dashboard');
      if (dash.activeYear) {
        setActivePeriodLabel(
          `TP ${dash.activeYear}${dash.activeSemester ? ` · ${dash.activeSemester}` : ''}`
        );
      } else {
        setActivePeriodLabel('');
      }
    } catch {
      // ignore silently
    }
  }, [user]);

  // Reset navigation if user switches or logs out, and enforce role visibility
  useEffect(() => {
    if (!user) {
      setActiveNav('dashboard');
      setActiveCbtSessionId(null);
      setMonitoringAssessmentId(null);
      setActivePeriodLabel('');
      return;
    }
    const allowed = NAV_ITEMS.some((i) => i.key === activeNav && i.roles.includes(user.role));
    if (!allowed) {
      setActiveNav('dashboard');
    }
  }, [user, activeNav]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <SchoolCrest school={school} sizeClass="w-14 h-14" />
          <div className="text-sm font-bold text-[#0B1F3A]">SIPENA CBT</div>
          <div className="text-xs text-slate-500">
            Memuat Sistem Informasi Penilaian dan Asesmen...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Full-viewport distraction-free CBT exam room for students
  if (activeCbtSessionId !== null && user.role === 'peserta_didik') {
    return (
      <CbtExamRoom
        sessionId={activeCbtSessionId}
        onExit={() => {
          setActiveCbtSessionId(null);
          setActiveNav('pelaksanaan');
        }}
      />
    );
  }

  const handleOpenMonitoring = (assessmentId: number) => {
    setMonitoringAssessmentId(assessmentId);
    setActiveNav('pelaksanaan');
  };

  const renderContent = () => {
    switch (activeNav) {
      case 'dashboard':
        return (
          <DashboardView
            onNavigate={setActiveNav}
            onPeriodLoaded={(lbl) => setActivePeriodLabel(lbl)}
          />
        );
      case 'master':
        return <MasterDataView onPeriodChanged={refreshActivePeriod} />;
      case 'bank_soal':
        return <QuestionBankView />;
      case 'kisi_kisi':
        return <BlueprintView />;
      case 'buat_asesmen':
        return <AssessmentsView onOpenMonitoring={handleOpenMonitoring} />;
      case 'jadwal':
        return <SchedulesView />;
      case 'pelaksanaan':
        return (
          <ExecutionView
            initialAssessmentId={monitoringAssessmentId}
            onStartSession={(sid) => setActiveCbtSessionId(sid)}
          />
        );
      case 'pemeriksaan':
        return <GradingView />;
      case 'hasil':
        return <ResultsView />;
      case 'analisis':
        return <AnalyticsView />;
      case 'laporan':
        return <ReportsView />;
      case 'pengaturan':
        return <SettingsView />;
      default:
        return (
          <DashboardView
            onNavigate={setActiveNav}
            onPeriodLoaded={(lbl) => setActivePeriodLabel(lbl)}
          />
        );
    }
  };

  return (
    <Layout
      activeNav={activeNav}
      onSelectNav={(key) => {
        if (key !== 'pelaksanaan') setMonitoringAssessmentId(null);
        setActiveNav(key);
      }}
      activePeriodLabel={activePeriodLabel}
    >
      {renderContent()}
    </Layout>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </ToastProvider>
  );
}
