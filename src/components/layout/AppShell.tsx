import React, { useState } from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  Globe,
  PlayCircle,
  Cpu,
  Terminal,
  FileBarChart2,
  Settings,
  HelpCircle,
  Sliders,
  Braces,
  Layers,
  KeyRound,
  Search,
  Bell,
  ChevronRight,
  Menu,
  X,
  ArrowLeftRight,
  Boxes,
  ListChecks,
  MousePointerClick,
  Link2,
} from 'lucide-react';
import { AppNotification, TestingApproach, WorkspaceView } from '../../types';
import { Logo } from '../ui/Logo';
import { Dropdown } from '../ui/Dropdown';
import { LiveClock, LiveTimestamp } from '../ui/LiveTimestamp';
import { useButtonListener } from '../ui/InteractionFeedbackProvider';

interface NavItem {
  id: WorkspaceView;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const WEB_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tests', label: 'Web Tests', icon: Globe },
  { id: 'test-cases', label: 'Test Cases', icon: ListChecks },
  { id: 'test-suites', label: 'Test Suites', icon: Boxes },
  { id: 'test-runs', label: 'Test Runs', icon: PlayCircle },
  { id: 'playwright-mcp', label: 'Playwright MCP', icon: Cpu },
  { id: 'playwright-cli', label: 'Playwright CLI', icon: Terminal },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const API_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'environments', label: 'Environments', icon: KeyRound },
  { id: 'collections', label: 'Collections', icon: Layers },
  { id: 'tests', label: 'API Tests', icon: Braces },
  { id: 'api-chains', label: 'API Chains', icon: Link2 },
  { id: 'test-runs', label: 'Test Runs', icon: PlayCircle },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface AppShellProps {
  approach: TestingApproach;
  activeView: WorkspaceView;
  navCounts?: Partial<Record<WorkspaceView, number>>;
  breadcrumbs: { label: string; onClick?: () => void }[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigate: (view: WorkspaceView) => void;
  onSwitchApproach: (approach: TestingApproach) => void;
  onReturnToApproachSelection: () => void;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  approach,
  activeView,
  navCounts = {},
  breadcrumbs,
  searchQuery,
  onSearchChange,
  onNavigate,
  onSwitchApproach,
  onReturnToApproachSelection,
  notifications,
  onMarkAllRead,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { totalClicks, setListenerModalOpen } = useButtonListener();
  const navItems = approach === 'web' ? WEB_NAV : API_NAV;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const isNavActive = (itemId: WorkspaceView) => {
    if (activeView === itemId) return true;
    if (itemId === 'projects' && activeView === 'project-detail') return true;
    if (itemId === 'tests' && activeView === 'test-builder') return true;
    if (itemId === 'test-runs' && activeView === 'execution') return true;
    return false;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#E5E7EB]">
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#E5E7EB]">
        <button
          type="button"
          onClick={onReturnToApproachSelection}
          className="cursor-pointer focus:outline-none"
          title="Return to Testing Approach Selection"
        >
          <Logo size="sm" />
        </button>
        <button
          type="button"
          className="lg:hidden p-1 text-[#64748B] hover:text-[#111827] rounded-md"
          onClick={() => setMobileOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-2.5 pt-2.5 pb-1 sm:hidden">
        <div className="grid grid-cols-2 gap-1 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-0.5">
          <button
            type="button"
            onClick={() => {
              onSwitchApproach('web');
              setMobileOpen(false);
            }}
            className={`px-2 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer ${
              approach === 'web' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#64748B]'
            }`}
          >
            Web Testing
          </button>
          <button
            type="button"
            onClick={() => {
              onSwitchApproach('api');
              setMobileOpen(false);
            }}
            className={`px-2 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer ${
              approach === 'api' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#64748B]'
            }`}
          >
            API Testing
          </button>
        </div>
      </div>

      <nav className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.id);
          const count = navCounts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] font-medium transition-all duration-150 cursor-pointer ${
                active
                  ? 'bg-[#635BFF]/10 text-[#635BFF]'
                  : 'text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate flex-1 text-left">{item.label}</span>
              {count !== undefined && (
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                    active ? 'bg-[#635BFF] text-white' : 'bg-[#F1F5F9] text-[#64748B]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-2.5 py-3 border-t border-[#E5E7EB] space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onNavigate('help');
            setMobileOpen(false);
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] font-medium transition-all duration-150 cursor-pointer ${
            activeView === 'help'
              ? 'bg-[#635BFF]/10 text-[#635BFF]'
              : 'text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]'
          }`}
        >
          <HelpCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>Help & Documentation</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onNavigate('settings');
            setMobileOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] font-medium text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition-all duration-150 cursor-pointer"
        >
          <Sliders className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>Application Preferences</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-56 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-[#111827]/30 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
        >
          <div className="w-60 h-full animate-fade-in" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navigation */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-[#E5E7EB] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-[8px] text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC]"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav className="flex items-center gap-1 text-[13px] min-w-0" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={`${crumb.label}-${idx}`}>
                    {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />}
                    {crumb.onClick && !isLast ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        className="text-[#64748B] hover:text-[#111827] truncate transition-colors cursor-pointer"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span
                        className={`truncate ${
                          isLast ? 'font-medium text-[#111827]' : 'text-[#64748B]'
                        }`}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LiveClock className="hidden xl:inline-flex" />

            <button
              type="button"
              onClick={() => setListenerModalOpen(true)}
              title="Open Global Button Listener & Confirmation Log"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] text-xs bg-[#F8FAFC] border border-[#E5E7EB] text-[#334155] hover:border-[#635BFF] hover:text-[#635BFF] transition-colors cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A] animate-pulse" />
              <MousePointerClick className="h-3.5 w-3.5 text-[#635BFF]" />
              <span className="hidden sm:inline font-medium">Listener</span>
              <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-white border border-[#E5E7EB]">
                {totalClicks}
              </span>
            </button>

            {/* Compact Approach Switcher */}
            <div
              className="hidden sm:inline-flex items-center bg-[#F8FAFC] border border-[#E5E7EB] rounded-[9px] p-0.5"
              role="group"
              aria-label="Testing Approach Switcher"
            >
              <button
                type="button"
                onClick={() => onSwitchApproach('web')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all duration-150 cursor-pointer ${
                  approach === 'web'
                    ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                <Globe className="h-3.5 w-3.5 text-[#635BFF]" strokeWidth={1.75} />
                <span>Web Testing</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchApproach('api')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all duration-150 cursor-pointer ${
                  approach === 'api'
                    ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                <Braces className="h-3.5 w-3.5 text-[#3B82F6]" strokeWidth={1.75} />
                <span>API Testing</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onReturnToApproachSelection}
              title="Approach Selection"
              className="inline-flex items-center gap-1 h-8 px-2 rounded-[8px] text-xs text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] border border-transparent hover:border-[#E5E7EB] transition-all duration-150 cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="hidden md:inline">Switch</span>
            </button>

            {/* Compact Search */}
            <div className="relative hidden md:block w-48">
              <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search..."
                aria-label="Search workspace"
                className="w-full h-8 pl-8 pr-2.5 text-xs bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#635BFF] transition-all duration-150"
              />
            </div>

            {/* Notifications */}
            <Dropdown
              trigger={
                <button
                  type="button"
                  className="relative h-8 w-8 flex items-center justify-center rounded-[8px] text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" strokeWidth={1.75} />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#635BFF]" />
                  )}
                </button>
              }
            >
              <div className="w-72">
                <div className="flex items-center justify-between px-3 py-2 border-b border-[#E5E7EB]">
                  <span className="text-xs font-semibold text-[#111827]">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      className="text-[11px] text-[#635BFF] hover:underline cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="px-3 py-5 text-center text-xs text-[#64748B]">No notifications yet.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#E5E7EB]">
                    {notifications.slice(0, 6).map((item) => (
                      <div key={item.id} className="px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#111827] truncate">{item.title}</span>
                          <LiveTimestamp iso={item.createdAt} showRelative={false} className="shrink-0" />
                        </div>
                        {item.description && (
                          <p className="text-[#64748B] mt-0.5 line-clamp-2">{item.description}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Dropdown>

            {/* Help Icon */}
            <button
              type="button"
              onClick={() => onNavigate('help')}
              className="h-8 w-8 flex items-center justify-center rounded-[8px] text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              aria-label="Help & Documentation"
            >
              <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto animate-fade-in">
          {children}
        </main>
      </div>
    </div>
  );
};
