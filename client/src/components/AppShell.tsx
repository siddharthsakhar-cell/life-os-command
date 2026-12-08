import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Brain,
  Briefcase,
  CheckSquare,
  Download,
  FileText,
  Film,
  Home,
  LayoutGrid,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Smile,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { GlobalSearchModal } from './GlobalSearchModal';
import { InstallAppModal } from './InstallAppModal';
import { ToastStack } from './ToastStack';

const PRIMARY_TABS = [
  { label: 'Tasks', path: '/tasks', icon: CheckSquare, shortcut: '1' },
  { label: 'Daily', path: '/daily', icon: Smile, shortcut: '2' },
  { label: 'Notes', path: '/notes', icon: FileText, shortcut: '3' },
  { label: 'Orders', path: '/orders', icon: Briefcase, shortcut: '4' },
  { label: 'Home', path: '/home', icon: Home, shortcut: '5' },
] as const;

const SUBPAGE_META: Record<string, { title: string; backTo: string }> = {
  '/notifications': { title: 'Notification Center', backTo: '/daily' },
  '/settings': { title: 'Profile & Settings', backTo: '/daily' },
  '/home/memory': { title: '5-Year AI Memory Vault', backTo: '/home' },
  '/home/gemini-notes': { title: 'Gemini Saved Plans', backTo: '/home' },
  '/home/video-saves': { title: 'Video Metadata Saves', backTo: '/home' },
  '/home/approvals': { title: 'Pending AI Approvals', backTo: '/home' },
};

function getPageTitle(pathname: string): string {
  if (SUBPAGE_META[pathname]) return SUBPAGE_META[pathname].title;
  const tab = PRIMARY_TABS.find((t) => pathname.startsWith(t.path));
  if (tab) return tab.label;
  return 'Daily';
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    theme,
    cycleTheme,
    unreadCount,
    pendingApprovalsCount,
    setSearchOpen,
    isAppInstalled,
    installApp,
  } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [railCollapsed, setRailCollapsed] = useState(false);

  const subpageInfo = SUBPAGE_META[location.pathname];
  const isSubpage = Boolean(subpageInfo);
  const pageTitle = getPageTitle(location.pathname);

  const initials = (user.name || 'S')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const quickShortcuts = [
    { label: '5-Year Memory Vault', path: '/home/memory', icon: Brain, badge: 0 },
    { label: 'Gemini Saved Plans', path: '/home/gemini-notes', icon: Sparkles, badge: 0 },
    { label: 'Video Metadata Saves', path: '/home/video-saves', icon: Film, badge: 0 },
    {
      label: 'Pending AI Approvals',
      path: '/home/approvals',
      icon: ShieldAlert,
      badge: pendingApprovalsCount,
    },
    { label: 'Notification Center', path: '/notifications', icon: Bell, badge: unreadCount },
  ];

  const handleContextNew = () => {
    const p = location.pathname;
    if (p.startsWith('/tasks')) {
      navigate('/tasks?new=1');
    } else if (p.startsWith('/notes')) {
      navigate('/notes?new=1');
    } else if (p.startsWith('/orders')) {
      navigate('/orders?new=1');
    } else if (p.startsWith('/home/memory')) {
      navigate('/home/memory?new=1');
    } else if (p.startsWith('/home/gemini-notes')) {
      navigate('/home/gemini-notes?new=1');
    } else {
      navigate('/tasks?new=1');
    }
  };

  const showFloatingPlus =
    !isSubpage &&
    (location.pathname.startsWith('/tasks') ||
      location.pathname.startsWith('/notes') ||
      location.pathname.startsWith('/orders'));

  return (
    <div className="min-h-screen flex" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      {/* Desktop Persistent Left Navigation Rail (>= 1024px) */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r sticky top-0 h-screen transition-all duration-200 ${
          railCollapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}
      >
        {/* Brand + Collapse */}
        <div className="flex items-center justify-between px-4 h-16">
          {!railCollapsed && (
            <button
              type="button"
              onClick={() => navigate('/daily')}
              className="flex items-center gap-2.5 text-left"
            >
              <div
                className="flex h-8 w-8 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
              >
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight leading-none">Life OS</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Personal Command
                </div>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setRailCollapsed((c) => !c)}
            className="rounded-xl p-2 transition hover:bg-white/5 active:scale-[0.98]"
            style={{ color: 'var(--text-secondary)' }}
            title={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label="Toggle sidebar"
          >
            {railCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* + New Context Action */}
        <div className="px-3 mb-3">
          <button
            type="button"
            onClick={handleContextNew}
            className={`w-full flex items-center justify-center gap-2 rounded-2xl py-2.5 font-medium text-sm transition active:scale-[0.98] shadow-sm ${
              railCollapsed ? 'px-0' : 'px-4'
            }`}
            style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
            title="New item in current tab"
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!railCollapsed && <span>New</span>}
          </button>
        </div>

        {/* Primary 5 Nav Items */}
        <nav className="px-3 space-y-1">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.path}
                to={tab.path}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition active:scale-[0.98] ${
                    railCollapsed ? 'justify-center px-0' : ''
                  } ${isActive ? '' : 'hover:bg-white/5'}`
                }
                style={({ isActive }) => ({
                  backgroundColor: isActive ? 'var(--accent-tint)' : 'transparent',
                  color: isActive ? 'var(--accent)' : 'var(--text-primary)',
                })}
                title={`${tab.label} (${tab.shortcut})`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!railCollapsed && (
                  <>
                    <span className="flex-1">{tab.label}</span>
                    <span className="text-[11px] font-mono opacity-45">{tab.shortcut}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Divider + Direct Quick-Access Shortcuts */}
        <div className="my-4 mx-4 border-t" style={{ borderColor: 'var(--border-hairline)' }} />

        <div className="px-3 flex-1 overflow-y-auto space-y-1">
          {!railCollapsed && (
            <div
              className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Command Hub
            </div>
          )}
          {quickShortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-full px-3.5 py-2 text-[13px] transition active:scale-[0.98] ${
                    railCollapsed ? 'justify-center px-0' : ''
                  } ${isActive ? '' : 'hover:bg-white/5'}`
                }
                style={({ isActive }) => ({
                  backgroundColor: isActive ? 'var(--accent-tint)' : 'transparent',
                  color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                })}
                title={item.label}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!railCollapsed && <span className="flex-1 truncate">{item.label}</span>}
                {!railCollapsed && item.badge > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                    style={{ backgroundColor: 'var(--danger)', color: '#131314' }}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>

        {/* Bottom-pinned Profile & Settings Card */}
        <div className="p-3 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className={`w-full flex items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-white/5 active:scale-[0.98] ${
              railCollapsed ? 'justify-center' : ''
            }`}
            style={{
              backgroundColor: location.pathname === '/settings' ? 'var(--accent-tint)' : 'var(--bg-pill)',
            }}
            title="Profile & Settings"
          >
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="h-8 w-8 rounded-full object-cover shrink-0"
              />
            ) : (
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
              >
                {initials}
              </div>
            )}
            {!railCollapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{user.name}</div>
                  <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {user.googleConnected ? 'Google Connected' : 'Local Workspace'}
                  </div>
                </div>
                <Settings className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header
          className="sticky top-0 z-30 flex items-center justify-between gap-3 h-14 lg:h-16 px-4 lg:px-6 border-b backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 88%, transparent)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isSubpage && subpageInfo && (
              <button
                type="button"
                onClick={() => navigate(subpageInfo.backTo)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition active:scale-[0.98]"
                style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>
            )}
            <h1 className="truncate text-lg lg:text-xl font-semibold tracking-tight">{pageTitle}</h1>
            {user.isDemo && !isSubpage && (
              <span
                className="hidden sm:inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--accent-tint)', color: 'var(--accent)' }}
              >
                Instant Workspace
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Desktop Global Search Trigger (/) */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition hover:brightness-110 active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
              title="Search (/)"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Search workspace...</span>
              <kbd
                className="rounded px-1.5 py-0.5 text-[10px] font-mono"
                style={{ backgroundColor: 'var(--bg-pill)' }}
              >
                /
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="sm:hidden flex h-9 w-9 items-center justify-center rounded-full transition active:scale-[0.98]"
              style={{ backgroundColor: 'var(--bg-pill)' }}
              aria-label="Search"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Universal Single-Button Install App (iPhone, Android, Windows, MacBook) */}
            {!isAppInstalled && (
              <button
                type="button"
                onClick={installApp}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition hover:brightness-110 active:scale-[0.98]"
                style={{
                  backgroundColor: 'var(--accent-tint)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }}
                title="Install App (iPhone, Android, Windows, MacBook)"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {/* Quick Theme Switcher */}
            <button
              type="button"
              onClick={cycleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-full transition hover:brightness-110 active:scale-[0.98]"
              style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}
              title={`Theme: ${theme} (tap to switch)`}
              aria-label="Toggle theme"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>

            {/* Notification Bell with Unread Badge */}
            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="relative flex h-9 w-9 items-center justify-center rounded-full transition hover:brightness-110 active:scale-[0.98]"
              style={{
                backgroundColor:
                  location.pathname === '/notifications' ? 'var(--accent-tint)' : 'var(--bg-pill)',
                color: location.pathname === '/notifications' ? 'var(--accent)' : 'var(--text-primary)',
              }}
              title="Notifications"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--danger)', color: '#131314' }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {/* Profile Avatar Button */}
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="flex h-9 w-9 items-center justify-center rounded-full overflow-hidden border transition active:scale-[0.98]"
              style={{
                borderColor:
                  location.pathname === '/settings' ? 'var(--accent)' : 'var(--border-hairline)',
                backgroundColor: 'var(--bg-pill)',
              }}
              title="Profile & Settings"
              aria-label="Profile & Settings"
            >
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                  {initials}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className={`flex-1 w-full mx-auto px-4 lg:px-6 py-4 lg:py-6 ${isSubpage ? 'pb-8' : 'pb-24 lg:pb-8'}`}>
          {children}
        </main>
      </div>

      {/* Mobile Fixed 5-Tab Bottom Navigation (< 1024px) — hidden on full-screen sub-pages */}
      {!isSubpage && (
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t pb-safe backdrop-blur-lg"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 95%, transparent)',
            borderColor: 'var(--border-hairline)',
          }}
          aria-label="Primary Navigation"
        >
          <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
            {PRIMARY_TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.path}
                  to={tab.path}
                  className="flex flex-col items-center justify-center gap-1 transition active:scale-[0.95]"
                  style={({ isActive }) => ({
                    color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                  })}
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className="flex items-center justify-center rounded-full px-4 py-1 transition-colors"
                        style={{
                          backgroundColor: isActive ? 'var(--accent-tint)' : 'transparent',
                        }}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                        {tab.label}
                      </span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}

      {/* Context-aware Floating + button (direct Task on Tasks, Note on Notes, Order on Orders) */}
      {showFloatingPlus && (
        <button
          type="button"
          onClick={handleContextNew}
          className="lg:hidden fixed right-4 bottom-20 z-30 flex h-12 w-12 items-center justify-center rounded-2xl shadow-xl transition active:scale-[0.94]"
          style={{ backgroundColor: 'var(--btn-fill)', color: 'var(--btn-text)' }}
          aria-label="Add new item"
        >
          <LayoutGrid className="hidden" />
          <Plus className="h-5 w-5" />
        </button>
      )}

      <ToastStack />
      <GlobalSearchModal />
      <InstallAppModal />
    </div>
  );
};
