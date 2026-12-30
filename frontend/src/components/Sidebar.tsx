import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileCheck,
  FilePlus2,
  FolderOpen,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Map as MapIcon,
  Mic,
  PackageSearch,
  ScanLine,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldPlus,
  UserCog,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { NavPage } from '../types';
import { BrandLogo } from './BrandLogo';

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onLogout: () => void;
  suspiciousCount: number;
  activeAlertCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

type NavGroup = {
  heading: string;
  items: { id: NavPage; label: string; icon: React.FC<{ className?: string }> }[];
};

const OFFICER_GROUPS: NavGroup[] = [
  {
    heading: 'MAIN',
    items: [
      { id: 'officer_dashboard', label: 'Officer Dashboard', icon: LayoutDashboard },
      { id: 'tracking', label: 'Live GIS Map', icon: MapIcon },
      { id: 'vehicles', label: 'Vehicle Search', icon: Search },
    ],
  },
  {
    heading: 'VERIFICATION & INSPECTION',
    items: [
      { id: 'unified_scanner', label: 'Vehicle Document Verification', icon: ScanLine },
      { id: 'fo_add_vehicle', label: 'Register New Vehicle', icon: FilePlus2 },
      { id: 'seizures', label: 'Temporary Seizure & Goods', icon: PackageSearch },
    ],
  },
  {
    heading: 'EVIDENCE',
    items: [
      { id: 'fo_evidence_upload', label: 'Photo / Video Capture', icon: Camera },
      { id: 'audio_studio', label: 'Audio Recording & STT', icon: Mic },
      { id: 'evidence_mgmt', label: 'Evidence Repository', icon: FolderOpen },
    ],
  },
  {
    heading: 'MONITORING',
    items: [
      { id: 'suspicious', label: 'Suspicious Vehicles', icon: AlertTriangle },
      { id: 'incidents', label: 'Incident Reporting', icon: ShieldAlert },
      { id: 'history', label: 'Inspection History', icon: History },
      { id: 'officer_activity', label: 'My Check Post Activity', icon: Video },
      { id: 'notifications', label: 'Notifications', icon: Bell },
    ],
  },
];

// Audio Transcript Review deliberately REMOVED from Senior Officer portal!
const SENIOR_GROUPS: NavGroup[] = [
  {
    heading: 'MAIN',
    items: [
      { id: 'dashboard', label: 'Senior Command Dashboard', icon: LayoutDashboard },
      { id: 'tracking', label: 'District GIS Monitoring', icon: MapIcon },
      { id: 'vehicles', label: 'Live Vehicle Registry', icon: Car },
    ],
  },
  {
    heading: 'ADMINISTRATION',
    items: [
      { id: 'checkposts', label: 'Check Post Management', icon: Shield },
      { id: 'fo_add_checkpost', label: 'Add New Check Post', icon: ShieldPlus },
      { id: 'officer_deployment', label: 'Officer Deployment', icon: Users },
      { id: 'user_mgmt', label: 'User Management', icon: UserCog },
      { id: 'admin_config', label: 'Verification & Config', icon: Settings },
    ],
  },
  {
    heading: 'MONITORING',
    items: [
      { id: 'fo_inspection', label: 'All Vehicle Inspections', icon: ClipboardCheck },
      { id: 'suspicious', label: 'Suspicious Vehicles', icon: AlertTriangle },
      { id: 'discrepancies', label: 'Pending Doc Verifications', icon: FileCheck },
      { id: 'seizures', label: 'Temporary Seizure & Goods', icon: PackageSearch },
      { id: 'incidents', label: 'Incident Management', icon: ShieldAlert },
      { id: 'evidence_mgmt', label: 'Evidence Repository', icon: FolderOpen },
    ],
  },
  {
    heading: 'ANALYTICS',
    items: [
      { id: 'senior_analytics', label: 'District Analytics', icon: BarChart3 },
      { id: 'reports', label: 'Check Post & Vehicle Charts', icon: BarChart3 },
    ],
  },
  {
    heading: 'REPORTS',
    items: [
      { id: 'senior_reports', label: 'PDF / Excel / CSV Downloads', icon: Download },
    ],
  },
  {
    heading: 'SECURITY',
    items: [
      { id: 'audit_logs', label: 'Audit Logs & Access', icon: Lock },
      { id: 'notifications', label: 'Notifications', icon: Bell },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  onLogout,
  suspiciousCount,
  activeAlertCount,
  collapsed,
  onToggleCollapse,
}) => {
  const { isAdmin } = useAuth();
  const groups = isAdmin ? SENIOR_GROUPS : OFFICER_GROUPS;

  return (
    <aside
      className={`${
        collapsed ? 'w-[72px]' : 'w-[262px]'
      } flex-shrink-0 bg-navy-900 text-slate-200 border-r border-navy-800 flex flex-col transition-all duration-200 select-none z-30`}
    >
      <div className="h-16 px-3.5 flex items-center justify-between border-b border-navy-800/90">
        <BrandLogo
          size={40}
          showText={!collapsed}
          subtitle={isAdmin ? 'Senior Command Portal' : 'Check Post Officer Portal'}
          authorityTag="Govt. of Karnataka • Shivamogga"
          variant="dark"
        />
        <button
          onClick={onToggleCollapse}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-navy-800 transition"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-2.5 px-2.5 space-y-3">
        {groups.map((grp) => (
          <div key={grp.heading}>
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-sky-400/80">
                {grp.heading}
              </div>
            )}
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                const badge =
                  item.id === 'suspicious' && suspiciousCount > 0
                    ? { count: suspiciousCount, cls: 'bg-red-600 text-white' }
                    : item.id === 'notifications' && activeAlertCount > 0
                    ? { count: activeAlertCount, cls: 'bg-amber-500 text-navy-950' }
                    : null;

                return (
                  <button
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition relative ${
                      active
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-[16px] h-[16px] flex-shrink-0 ${
                        active
                          ? 'text-white'
                          : item.id === 'suspicious' && suspiciousCount > 0
                          ? 'text-red-400'
                          : 'text-blue-300/80'
                      }`}
                    />
                    {!collapsed && <span className="truncate flex-1 text-left">{item.label}</span>}
                    {!collapsed && badge && (
                      <span
                        className={`px-1.5 py-0.5 min-w-[18px] text-center rounded-full text-[9px] font-bold ${badge.cls}`}
                      >
                        {badge.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-2.5 border-t border-navy-800/90 space-y-2">
        {!collapsed && (
          <div className={`rounded-xl border px-3 py-1.5 text-[10px] leading-snug ${isAdmin ? 'bg-blue-950/60 border-blue-500/30 text-blue-200' : 'bg-teal-950/60 border-teal-500/30 text-teal-200'}`}>
            <div className="font-extrabold uppercase tracking-wider">
              {isAdmin ? 'Senior Officer Mode' : 'Field Officer Mode'}
            </div>
            <div className="opacity-80">RBAC Enforced • Frozen Suspicious GIS</div>
          </div>
        )}
        <button
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12px] font-medium text-red-300 hover:bg-red-500/15 hover:text-red-200 transition"
        >
          <LogOut className="w-[16px] h-[16px] flex-shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </aside>
  );
};
