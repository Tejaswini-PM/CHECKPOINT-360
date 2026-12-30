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
import { useTranslation } from 'react-i18next';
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
  headingKey: string;
  items: { id: NavPage; labelKey: string; icon: React.FC<{ className?: string }> }[];
};

const OFFICER_GROUPS: NavGroup[] = [
  {
    headingKey: 'nav.groups.main',
    items: [
      { id: 'officer_dashboard', labelKey: 'nav.officer_dashboard', icon: LayoutDashboard },
      { id: 'tracking', labelKey: 'nav.tracking', icon: MapIcon },
      { id: 'vehicles', labelKey: 'nav.vehicles', icon: Search },
    ],
  },
  {
    headingKey: 'nav.groups.verificationInspection',
    items: [
      { id: 'unified_scanner', labelKey: 'nav.unified_scanner', icon: ScanLine },
      { id: 'fo_add_vehicle', labelKey: 'nav.fo_add_vehicle', icon: FilePlus2 },
      { id: 'seizures', labelKey: 'nav.seizures', icon: PackageSearch },
    ],
  },
  {
    headingKey: 'nav.groups.evidence',
    items: [
      { id: 'fo_evidence_upload', labelKey: 'nav.fo_evidence_upload', icon: Camera },
      { id: 'audio_studio', labelKey: 'nav.audio_studio', icon: Mic },
      { id: 'evidence_mgmt', labelKey: 'nav.evidence_mgmt', icon: FolderOpen },
    ],
  },
  {
    headingKey: 'nav.groups.monitoring',
    items: [
      { id: 'suspicious', labelKey: 'nav.suspicious', icon: AlertTriangle },
      { id: 'incidents', labelKey: 'nav.incidents', icon: ShieldAlert },
      { id: 'history', labelKey: 'nav.history', icon: History },
      { id: 'officer_activity', labelKey: 'nav.officer_activity', icon: Video },
      { id: 'notifications', labelKey: 'nav.notifications', icon: Bell },
    ],
  },
];

// Audio Transcript Review deliberately REMOVED from Senior Officer portal!
const SENIOR_GROUPS: NavGroup[] = [
  {
    headingKey: 'nav.groups.main',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
      { id: 'tracking', labelKey: 'nav.tracking_senior', icon: MapIcon },
      { id: 'vehicles', labelKey: 'nav.vehicles_senior', icon: Car },
    ],
  },
  {
    headingKey: 'nav.groups.administration',
    items: [
      { id: 'checkposts', labelKey: 'nav.checkposts', icon: Shield },
      { id: 'fo_add_checkpost', labelKey: 'nav.fo_add_checkpost', icon: ShieldPlus },
      { id: 'officer_deployment', labelKey: 'nav.officer_deployment', icon: Users },
      { id: 'user_mgmt', labelKey: 'nav.user_mgmt', icon: UserCog },
      { id: 'admin_config', labelKey: 'nav.admin_config', icon: Settings },
    ],
  },
  {
    headingKey: 'nav.groups.monitoring',
    items: [
      { id: 'fo_inspection', labelKey: 'nav.fo_inspection', icon: ClipboardCheck },
      { id: 'suspicious', labelKey: 'nav.suspicious', icon: AlertTriangle },
      { id: 'discrepancies', labelKey: 'nav.discrepancies', icon: FileCheck },
      { id: 'seizures', labelKey: 'nav.seizures', icon: PackageSearch },
      { id: 'incidents', labelKey: 'nav.incidents_senior', icon: ShieldAlert },
      { id: 'evidence_mgmt', labelKey: 'nav.evidence_mgmt', icon: FolderOpen },
    ],
  },
  {
    headingKey: 'nav.groups.analytics',
    items: [
      { id: 'senior_analytics', labelKey: 'nav.senior_analytics', icon: BarChart3 },
      { id: 'reports', labelKey: 'nav.reports', icon: BarChart3 },
    ],
  },
  {
    headingKey: 'nav.groups.reports',
    items: [
      { id: 'senior_reports', labelKey: 'nav.senior_reports', icon: Download },
    ],
  },
  {
    headingKey: 'nav.groups.security',
    items: [
      { id: 'audit_logs', labelKey: 'nav.audit_logs', icon: Lock },
      { id: 'notifications', labelKey: 'nav.notifications', icon: Bell },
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
  const { t } = useTranslation();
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
          subtitle={isAdmin ? t('roles.seniorPortal') : t('roles.officerPortal')}
          authorityTag={t('brand.govtShort')}
          variant="dark"
        />
        <button
          onClick={onToggleCollapse}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-navy-800 transition"
          title={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-2.5 px-2.5 space-y-3">
        {groups.map((grp) => (
          <div key={grp.headingKey}>
            {!collapsed && (
              <div className="px-2.5 pb-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-sky-400/80">
                {t(grp.headingKey)}
              </div>
            )}
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                const label = t(item.labelKey);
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
                    title={collapsed ? label : undefined}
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
                    {!collapsed && <span className="truncate flex-1 text-left">{label}</span>}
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
              {isAdmin ? t('roles.seniorMode') : t('roles.fieldMode')}
            </div>
            <div className="opacity-80">{t('roles.rbacEnforced')}</div>
          </div>
        )}
        <button
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12px] font-medium text-red-300 hover:bg-red-500/15 hover:text-red-200 transition"
        >
          <LogOut className="w-[16px] h-[16px] flex-shrink-0" />
          {!collapsed && <span>{t('nav.logout')}</span>}
        </button>
      </div>
    </aside>
  );
};
