import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { useTracking } from './context/TrackingContext';
import { isPushSupported, registerServiceWorker, subscribeToWebPush } from './utils/webPush';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { LiveAlertDrawer } from './components/LiveAlertDrawer';
import { LoginPage } from './pages/LoginPage';
import { CommandDashboardPage } from './pages/CommandDashboardPage';
import { OfficerDashboardPage } from './pages/OfficerDashboardPage';
import { LiveTrackingPage } from './pages/LiveTrackingPage';
import { VehicleRegistryPage } from './pages/VehicleRegistryPage';
import { SuspiciousVehiclesPage } from './pages/SuspiciousVehiclesPage';
import { CheckPostsPage } from './pages/CheckPostsPage';
import { TrackingHistoryPage } from './pages/TrackingHistoryPage';
import { AlertsPage } from './pages/AlertsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AddVehiclePage } from './pages/AddVehiclePage';
import { VehicleInspectionPage } from './pages/VehicleInspectionPage';
import { AddCheckPostPage } from './pages/AddCheckPostPage';
import { NumberPlateScannerPage } from './pages/NumberPlateScannerPage';
import { EvidenceManagementPage } from './pages/EvidenceManagementPage';
import {
  NewlyRegisteredCheckPostsPage,
  NewlyRegisteredVehiclesPage,
} from './pages/NewlyRegisteredPages';
import { DocumentScannerPage } from './pages/DocumentScannerPage';
import {
  CashGoodsPage,
  DocumentVerificationPage,
  JourneyInfoPage,
} from './pages/InspectionWorkflowPage';
import { AudioRecordingPage } from './pages/AudioRecordingPage';
import { IncidentsPage } from './pages/IncidentsPage';
import {
  SeniorAnalyticsPage,
  SeniorReportsPage,
} from './pages/SeniorAnalyticsReportsPage';
import {
  AuditLogsPage,
  DiscrepanciesPage,
  NotificationsPage,
  OfficerDeploymentPage,
  UserManagementPage,
} from './pages/SeniorAdminPages';
import {
  UnifiedDocumentScannerPage,
  type VerifiedSessionHandoff,
} from './pages/UnifiedDocumentScannerPage';
import { TemporarySeizurePage } from './pages/TemporarySeizurePage';
import { AdminConfigPage } from './pages/AdminConfigPage';
import type { NavPage } from './types';

const PAGE_TITLES: Record<NavPage, string> = {
  dashboard: 'Senior Officer Command Dashboard',
  officer_dashboard: 'Check Post Officer Dashboard',
  tracking: 'Live GIS Vehicle Tracking — Shivamogga',
  vehicles: 'Vehicle Registry & Search',
  suspicious: 'Suspicious Vehicles (Static / Frozen)',
  checkposts: 'Check Post Management',
  history: 'Vehicle & Inspection History',
  alerts: 'Alerts & Notifications',
  reports: 'Check Post & Vehicle Charts',
  settings: 'System Settings',
  evidence_mgmt: 'Evidence Repository',
  fo_add_vehicle: 'Register New Vehicle',
  fo_inspection: 'Vehicle Inspection',
  fo_add_checkpost: 'Add New Check Post (Senior Only)',
  fo_ocr_scanner: 'Number Plate Scanner (OCR)',
  fo_evidence_upload: 'Photo / Video Capture & Upload',
  fo_new_vehicles: 'Newly Registered Vehicles',
  fo_new_checkposts: 'Newly Registered Check Posts',
  unified_scanner: 'Unified Vehicle Document Verification',
  seizures: 'Temporary Seizure & Goods Inspection',
  admin_config: 'Administrator Verification & Config',
  scan_plate: 'Number Plate Scanner (OCR)',
  scan_dl: 'Driving Licence Scanner (OCR)',
  scan_rc: 'RC Certificate Scanner (OCR)',
  scan_insurance: 'Insurance Certificate Scanner (OCR)',
  scan_fitness: 'Fitness Certificate Scanner (OCR)',
  scan_permit: 'Vehicle Permit Scanner (OCR)',
  doc_verification: 'Document Consistency & Comparison',
  journey_info: 'Journey Purpose & Destination',
  cash_goods: 'Cash & Goods Inspection',
  audio_studio: 'Audio Recording & Speech-to-Text',
  incidents: 'Violation & Incident Management',
  notifications: 'Notifications Center',
  officer_activity: 'My Check Post Activity',
  discrepancies: 'Pending Document Verifications',
  officer_deployment: 'Officer Deployment & Instructions',
  user_mgmt: 'Administrative User Management',
  senior_analytics: 'District Analytics (Senior)',
  senior_reports: 'Senior Officer Report Downloads (PDF/Excel/CSV)',
  audit_logs: 'Audit Logs & Evidence Access History',
};

const ADMIN_ONLY_PAGES: NavPage[] = [
  'fo_add_checkpost',
  'officer_deployment',
  'user_mgmt',
  'admin_config',
  'senior_analytics',
  'senior_reports',
  'audit_logs',
];

export const App: React.FC = () => {
  const { t } = useTranslation();
  const { user, loading, isAdmin, logout } = useAuth();
  const { vehicles, alerts, activeAlertCount, toasts, dismissToast, refreshAll } = useTracking();

  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedCheckPostId, setSelectedCheckPostId] = useState<string | null>(null);
  const [historyVehicleId, setHistoryVehicleId] = useState<string | null>(null);
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false);
  const [ocrPrefillPlate, setOcrPrefillPlate] = useState<string | null>(null);
  const [verifiedSession, setVerifiedSession] = useState<VerifiedSessionHandoff | null>(null);
  const [workflowVehicleId, setWorkflowVehicleId] = useState<string | null>(null);
  const [showPushPrompt, setShowPushPrompt] = useState(false);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const et = (params.get('entity_type') || '').toUpperCase();
    const eid = params.get('entity_id') || '';
    if (et && eid) {
      if (et === 'VEHICLE') {
        setSelectedCheckPostId(null);
        setSelectedVehicleId(eid);
        setActivePage('tracking');
      } else if (et === 'SEIZURE') {
        setActivePage('seizures');
      } else if (et === 'INSPECTION') {
        setWorkflowVehicleId(eid);
        setActivePage('fo_inspection');
      } else if (et === 'INCIDENT') {
        setActivePage('incidents');
      } else if (et === 'VERIFICATION') {
        setActivePage('unified_scanner');
      } else {
        setActivePage('notifications');
      }
      window.history.replaceState({}, '', window.location.pathname);
    } else {
      setActivePage(user.role === 'admin' ? 'dashboard' : 'officer_dashboard');
    }
    registerServiceWorker();
    if (isPushSupported() && Notification.permission === 'default') {
      setShowPushPrompt(true);
    }
  }, [user?.id, user?.role]);

  // Listen for clicks on background Web Push notifications from Service Worker
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (evt: MessageEvent) => {
      if (evt.data?.type !== 'CP360_NOTIFICATION_CLICK') return;
      const d = evt.data?.data || {};
      const et = String(d.entity_type || '').toUpperCase();
      const eid = String(d.entity_id || '');
      if (et === 'VEHICLE' && eid) {
        setSelectedCheckPostId(null);
        setSelectedVehicleId(eid);
        setActivePage('tracking');
      } else if (et === 'SEIZURE') {
        setActivePage('seizures');
      } else if (et === 'INSPECTION') {
        if (eid) setWorkflowVehicleId(eid);
        setActivePage('fo_inspection');
      } else if (et === 'INCIDENT') {
        setActivePage('incidents');
      } else if (et === 'VERIFICATION') {
        setActivePage('unified_scanner');
      } else {
        setActivePage('notifications');
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060f1e] text-white flex flex-col items-center justify-center gap-3">
        <div className="h-10 w-10 rounded-full border-4 border-sky-500 border-t-transparent animate-spin" />
        <div className="text-xs font-mono tracking-widest uppercase text-sky-300">
          {t('common.initializing')}
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const suspiciousCount = vehicles.filter((v) => v.risk_status === 'SUSPICIOUS').length;

  const safeNavigate = (page: NavPage) => {
    if (!isAdmin && ADMIN_ONLY_PAGES.includes(page)) {
      setActivePage('officer_dashboard');
      return;
    }
    setActivePage(page);
  };

  const inspectVehicleOnMap = (id: string) => {
    setSelectedCheckPostId(null);
    setSelectedVehicleId(id);
    setAlertDrawerOpen(false);
    setActivePage('tracking');
  };

  const inspectCheckPostOnMap = (id: string) => {
    setSelectedVehicleId(null);
    setSelectedCheckPostId(id);
    setAlertDrawerOpen(false);
    setActivePage('tracking');
  };

  const openVehicleHistory = (id: string) => {
    setHistoryVehicleId(id);
    setActivePage('history');
  };

  const proceedFromOcr = (plate: string) => {
    setOcrPrefillPlate(plate);
    setActivePage('fo_add_vehicle');
  };

  const handleVerifiedHandoff = (handoff: VerifiedSessionHandoff) => {
    setVerifiedSession(handoff);
    setOcrPrefillPlate(handoff.registrationNumber || null);
    setActivePage('fo_add_vehicle');
  };

  const openNotificationEntity = (entityType: string, entityId: string) => {
    const et = (entityType || '').toUpperCase();
    if (et === 'VEHICLE' && entityId) inspectVehicleOnMap(entityId);
    else if (et === 'SEIZURE') setActivePage('seizures');
    else if (et === 'INSPECTION') {
      if (entityId) setWorkflowVehicleId(entityId);
      setActivePage('fo_inspection');
    } else if (et === 'INCIDENT') setActivePage('incidents');
    else if (et === 'VERIFICATION') setActivePage('unified_scanner');
    else setActivePage('notifications');
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-100 text-slate-900">
      <Sidebar
        activePage={activePage}
        onNavigate={safeNavigate}
        onLogout={logout}
        suspiciousCount={suspiciousCount}
        activeAlertCount={activeAlertCount}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        <TopBar
          pageTitle={t(`pages.${activePage}`, { defaultValue: PAGE_TITLES[activePage] })}
          onOpenAlerts={() => setAlertDrawerOpen((o) => !o)}
          onOpenNotificationsPage={() => safeNavigate('notifications')}
          onOpenEntity={openNotificationEntity}
        />

        {showPushPrompt && (
          <div className="bg-blue-900 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 z-20 border-b border-blue-700">
            <span>
              <strong>{t('topbar.pushPromptStrong')}</strong> {t('topbar.pushPromptBody')}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const savedCp = (() => {
                    try { return localStorage.getItem('cp360_selected_station') || ''; } catch { return ''; }
                  })();
                  await subscribeToWebPush(isAdmin ? 'ALL' : savedCp);
                  setShowPushPrompt(false);
                }}
                className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy-950 font-extrabold"
              >
                {t('topbar.enableNotifications')}
              </button>
              <button
                type="button"
                onClick={() => setShowPushPrompt(false)}
                className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-semibold"
              >
                {t('topbar.later')}
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden relative">
          {activePage === 'officer_dashboard' && (
            <OfficerDashboardPage
              onNavigate={safeNavigate}
              onInspectVehicle={inspectVehicleOnMap}
              onSelectCheckPost={(cpId) => setSelectedCheckPostId(cpId)}
            />
          )}
          {activePage === 'dashboard' && (
            <CommandDashboardPage
              onNavigate={safeNavigate}
              onInspectVehicle={inspectVehicleOnMap}
              onInspectCheckPost={inspectCheckPostOnMap}
            />
          )}
          {activePage === 'tracking' && (
            <LiveTrackingPage
              selectedVehicleId={selectedVehicleId}
              selectedCheckPostId={selectedCheckPostId}
              onSelectVehicle={setSelectedVehicleId}
              onSelectCheckPost={setSelectedCheckPostId}
              onViewHistory={openVehicleHistory}
            />
          )}
          {activePage === 'vehicles' && (
            <VehicleRegistryPage onInspectVehicle={inspectVehicleOnMap} />
          )}
          {activePage === 'suspicious' && (
            <SuspiciousVehiclesPage onInspectVehicle={inspectVehicleOnMap} />
          )}
          {activePage === 'checkposts' && (
            <CheckPostsPage onInspectCheckPost={inspectCheckPostOnMap} />
          )}
          {activePage === 'history' && <TrackingHistoryPage initialVehicleId={historyVehicleId} />}
          {activePage === 'alerts' && <AlertsPage onInspectVehicle={inspectVehicleOnMap} />}
          {activePage === 'reports' && <ReportsPage />}
          {activePage === 'settings' && <SettingsPage />}

          {/* Unified Vehicle Document Verification Scanner */}
          {activePage === 'unified_scanner' && (
            <UnifiedDocumentScannerPage onProceedToRegistration={handleVerifiedHandoff} />
          )}

          {/* Temporary Seizure & Goods Inspection */}
          {activePage === 'seizures' && (
            <TemporarySeizurePage
              initialVehicleId={workflowVehicleId}
              onInspectVehicle={(vid) => {
                setWorkflowVehicleId(vid);
                setActivePage('fo_inspection');
              }}
            />
          )}

          {/* Individual Scanners retained for direct deep links */}
          {activePage === 'scan_plate' && <DocumentScannerPage docType="NUMBER_PLATE" />}
          {activePage === 'scan_dl' && <DocumentScannerPage docType="DRIVING_LICENCE" />}
          {activePage === 'scan_rc' && <DocumentScannerPage docType="RC" />}
          {activePage === 'scan_insurance' && <DocumentScannerPage docType="INSURANCE" />}
          {activePage === 'scan_fitness' && <DocumentScannerPage docType="FITNESS" />}
          {activePage === 'scan_permit' && <DocumentScannerPage docType="PERMIT" />}

          {/* Workflow: Comparison, Journey, Cash/Goods */}
          {activePage === 'doc_verification' && <DocumentVerificationPage />}
          {activePage === 'journey_info' && <JourneyInfoPage />}
          {activePage === 'cash_goods' && <CashGoodsPage />}

          {/* Officer Audio Studio ONLY (Senior Officer Audio Transcript Review REMOVED!) */}
          {activePage === 'audio_studio' && !isAdmin && <AudioRecordingPage />}

          {/* Incidents & Notifications */}
          {activePage === 'incidents' && <IncidentsPage />}
          {activePage === 'notifications' && (
            <NotificationsPage onOpenEntity={openNotificationEntity} />
          )}
          {activePage === 'officer_activity' && <TrackingHistoryPage initialVehicleId="ALL" />}

          {/* Field Operations */}
          {activePage === 'fo_add_vehicle' && (
            <AddVehiclePage
              prefilledPlate={ocrPrefillPlate}
              verifiedSession={verifiedSession}
              onOpenUnifiedScanner={() => safeNavigate('unified_scanner')}
              onClearPrefill={() => {
                setOcrPrefillPlate(null);
                setVerifiedSession(null);
              }}
              onVehicleCreated={(vid) => {
                setWorkflowVehicleId(vid);
                inspectVehicleOnMap(vid);
              }}
              onProceedToInspection={(vid) => {
                setWorkflowVehicleId(vid);
                setActivePage('fo_inspection');
              }}
            />
          )}
          {activePage === 'fo_inspection' && (
            <VehicleInspectionPage
              initialVehicleId={workflowVehicleId}
              onOpenHistory={openVehicleHistory}
              onOpenSeizure={(vid) => {
                setWorkflowVehicleId(vid);
                setActivePage('seizures');
              }}
              onOpenScanner={() => safeNavigate('unified_scanner')}
            />
          )}
          {activePage === 'fo_add_checkpost' && isAdmin && (
            <AddCheckPostPage onCheckPostCreated={(cid) => inspectCheckPostOnMap(cid)} />
          )}
          {activePage === 'fo_ocr_scanner' && (
            <NumberPlateScannerPage
              onProceedToAddVehicle={proceedFromOcr}
              onInspectVehicle={inspectVehicleOnMap}
            />
          )}
          {activePage === 'fo_evidence_upload' && <EvidenceManagementPage initialTab="upload" />}
          {activePage === 'evidence_mgmt' && <EvidenceManagementPage initialTab="library" />}
          {activePage === 'fo_new_vehicles' && (
            <NewlyRegisteredVehiclesPage
              onInspectVehicle={inspectVehicleOnMap}
              onNavigate={safeNavigate}
            />
          )}
          {activePage === 'fo_new_checkposts' && (
            <NewlyRegisteredCheckPostsPage
              onInspectCheckPost={inspectCheckPostOnMap}
              onNavigate={safeNavigate}
            />
          )}

          {/* Senior-Only Admin, Analytics, Reports & Config */}
          {activePage === 'discrepancies' && <DiscrepanciesPage />}
          {activePage === 'officer_deployment' && isAdmin && <OfficerDeploymentPage />}
          {activePage === 'user_mgmt' && isAdmin && <UserManagementPage />}
          {activePage === 'admin_config' && isAdmin && <AdminConfigPage />}
          {activePage === 'senior_analytics' && isAdmin && <SeniorAnalyticsPage />}
          {activePage === 'senior_reports' && isAdmin && <SeniorReportsPage />}
          {activePage === 'audit_logs' && isAdmin && <AuditLogsPage />}
        </main>

        {/* Global Alert Drawer */}
        <AnimatePresence>
          {alertDrawerOpen && (
            <motion.div
              initial={{ x: 360, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 360, opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="absolute top-16 right-0 bottom-0 w-full max-w-[360px] shadow-2xl border-l border-slate-200 z-[1200]"
            >
              <LiveAlertDrawer
                alerts={alerts}
                onClose={() => setAlertDrawerOpen(false)}
                onSelectVehicle={inspectVehicleOnMap}
                onRefresh={refreshAll}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Live Toast Notifications */}
        <div className="fixed bottom-4 right-4 z-[2000] flex flex-col gap-2 max-w-sm pointer-events-none">
          <AnimatePresence>
            {toasts.map((toast) => {
              const cls =
                toast.severity === 'CRITICAL'
                  ? 'bg-red-700 border-red-400 text-white'
                  : toast.severity === 'WARNING'
                  ? 'bg-amber-600 border-amber-300 text-white'
                  : toast.severity === 'RESOLVED'
                  ? 'bg-emerald-700 border-emerald-300 text-white'
                  : 'bg-navy-900 border-sky-400/50 text-white';
              const Icon =
                toast.severity === 'CRITICAL' || toast.severity === 'WARNING'
                  ? AlertTriangle
                  : toast.severity === 'RESOLVED'
                  ? CheckCircle2
                  : Info;
              return (
                <motion.div
                  key={toast.id}
                  initial={{ opacity: 0, y: 16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 12, scale: 0.96 }}
                  className={`pointer-events-auto rounded-xl border shadow-xl px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${cls}`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="font-extrabold truncate">{toast.title}</div>
                    <div className="opacity-90 text-[11px] line-clamp-2 mt-0.5">{toast.message}</div>
                    {toast.vehicleId && (
                      <button
                        onClick={() => {
                          inspectVehicleOnMap(toast.vehicleId!);
                          dismissToast(toast.id);
                        }}
                        className="mt-1 underline font-bold text-[10px]"
                      >
                        {t('common.reviewOnGisMap')}
                      </button>
                    )}
                  </div>
                  <button onClick={() => dismissToast(toast.id)} className="opacity-75 hover:opacity-100">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};

export default App;
