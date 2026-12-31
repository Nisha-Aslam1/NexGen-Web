import React, { useEffect, useRef, useState } from 'react';
import { useApp, AdminTab, canAccessAdminTab, normalizeUserRole } from '../../context/AppContext.tsx';
import { useAdminChat, ChatNotifyMode } from '../../context/AdminChatContext.tsx';
import { authFetch, setInMemoryAuthToken } from '../../lib/api.ts';
import { TwoFactorSettingsCard } from './TwoFactorSettingsCard.tsx';
import { VolunteerIdCardModal } from './VolunteerIdCardModal.tsx';
import {
  LayoutDashboard,
  FileCheck2,
  Users,
  Award,
  Calendar,
  Newspaper,
  UserCheck,
  Image as ImageIcon,
  Mail,
  Settings,
  ShieldCheck,
  Activity,
  LogOut,
  Menu,
  X,
  ExternalLink,
  Bell,
  BellRing,
  Search,
  Plus,
  Database,
  RefreshCw,
  Radio,
  Code2,
  Video,
  Send,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  HelpCircle,
  CreditCard,
  ScrollText,
  BadgeCheck,
  HeartHandshake,
  Wallet,
  MessageSquare,
  Link2,
  Sparkles,
  Layers,
  Volume2,
  VolumeX,
  Inbox,
  Briefcase
} from 'lucide-react';

export const AdminLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    adminTab,
    setAdminTab,
    currentUser,
    logout,
    setActivePage,
    isSyncing,
    lastSyncTime,
    pendingApplicationsCount,
    pendingMembershipApplicationsCount,
    pendingPaymentsCount,
    pendingDonationsCount,
    unreadContactsCount,
    draftsCount,
    events,
    news,
    programs,
    team,
    faqs,
    triggerRealtimeSync,
    addToast,
    settings
  } = useApp();
  const membershipEnabled = settings?.membershipPortalEnabled !== false;
  const {
    totalUnreadCount,
    notificationPermission,
    backgroundPushActive,
    backgroundPushError,
    isInIframe,
    notifyMode,
    setNotifyMode,
    notifyApplications,
    setNotifyApplications,
    soundEnabled,
    setSoundEnabled,
    recentAlerts,
    markAllAlertsRead,
    clearRecentAlerts,
    requestBrowserNotifications,
    testNotificationAlert,
    selectRoom,
    wsConnected
  } = useAdminChat();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [showMyIdCard, setShowMyIdCard] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  const [dismissed2faReminder, setDismissed2faReminder] = useState(false);
  const [dismissedNotifBanner, setDismissedNotifBanner] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notifPanelRef = useRef<HTMLDivElement | null>(null);
  const notifBellBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!notificationsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        notifPanelRef.current &&
        !notifPanelRef.current.contains(target) &&
        notifBellBtnRef.current &&
        !notifBellBtnRef.current.contains(target)
      ) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notificationsOpen]);

  const unreadAlertsCount = recentAlerts.filter(a => !a.read).length;
  const totalAttentionCount =
    unreadAlertsCount +
    pendingApplicationsCount +
    (membershipEnabled ? pendingMembershipApplicationsCount || 0 : 0) +
    totalUnreadCount;

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdForm.newPassword.length < 8 || !/[a-zA-Z]/.test(pwdForm.newPassword) || !/[\d\W_]/.test(pwdForm.newPassword)) {
      addToast('New password must be at least 8 characters and include letters plus a number or symbol.', 'error');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      addToast('New password and confirmation do not match.', 'error');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await authFetch('/api/auth/change-password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update password');
      if (data.token) {
        setInMemoryAuthToken(data.token);
      }
      addToast(data.message || 'Password updated successfully!', 'success');
      setIsPasswordModalOpen(false);
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      addToast(err.message || 'Could not update password', 'error');
    } finally {
      setSavingPwd(false);
    }
  };

  type NavItem = { tab: AdminTab; label: string; icon: React.ElementType; badge?: number };

  const roleKey = normalizeUserRole(currentUser?.role);
  const roleDraftsBadge = (() => {
    const draftEventsCount = events.filter(e => e.status === 'Draft').length;
    const draftNewsCount = news.filter(n => n.status === 'Draft').length;
    const draftProgramsCount = programs.filter(p => p.status === 'Draft').length;
    const inactiveTeamCount = team.filter(t => t.active === false).length;
    const hiddenFaqsCount = faqs.filter(f => f.active === false).length;
    if (roleKey === 'COMMUNICATIONS_OFFICER') return draftNewsCount + hiddenFaqsCount;
    if (roleKey === 'EVENT_COORDINATOR') return draftEventsCount + draftProgramsCount;
    const computedTotal = draftEventsCount + draftNewsCount + draftProgramsCount + inactiveTeamCount + hiddenFaqsCount;
    return Math.max(computedTotal, draftsCount);
  })();

  const allManagementNav: NavItem[] = [
    { tab: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { tab: 'admin-ai', label: 'Admin AI Assistant', icon: Sparkles },
    { tab: 'drafts', label: 'Draft Center', icon: Layers, badge: roleDraftsBadge },
    { tab: 'team-chat', label: 'Team Chat', icon: MessageSquare, badge: totalUnreadCount },
    { tab: 'meetings', label: 'Video Meetings', icon: Video },
    { tab: 'analytics', label: 'Live Analytics', icon: Radio },
    { tab: 'short-links', label: 'URL Shortener', icon: Link2 },
    { tab: 'applications', label: 'Applications', icon: FileCheck2, badge: pendingApplicationsCount },
    { tab: 'designation-applications', label: 'Designations', icon: Briefcase },
    { tab: 'volunteers', label: 'Volunteers', icon: Users },
    ...(membershipEnabled
      ? [{ tab: 'memberships' as AdminTab, label: 'Memberships', icon: BadgeCheck, badge: pendingMembershipApplicationsCount }]
      : []),
    { tab: 'payments', label: 'Payments & QR', icon: Wallet, badge: pendingPaymentsCount },
    { tab: 'donations', label: 'Donations', icon: HeartHandshake, badge: pendingDonationsCount },
    { tab: 'id-cards', label: 'ID Card Records', icon: CreditCard },
    { tab: 'official-letters', label: 'Official Letters', icon: ScrollText },
    { tab: 'certificates', label: 'Certificates', icon: Award },
    { tab: 'programs', label: 'Programs', icon: Award },
    { tab: 'events', label: 'Events', icon: Calendar },
    { tab: 'news', label: 'News & CMS', icon: Newspaper }
  ];
  const navManagement = allManagementNav.filter(item => canAccessAdminTab(item.tab, currentUser?.role));

  const allOrganizationNav: NavItem[] = [
    { tab: 'team', label: 'Team', icon: UserCheck },
    { tab: 'gallery', label: 'Gallery', icon: ImageIcon },
    { tab: 'faqs', label: 'FAQs & Help', icon: HelpCircle },
    { tab: 'contacts', label: 'Inquiries', icon: Mail, badge: unreadContactsCount },
    { tab: 'email', label: 'Send Email', icon: Send },
    { tab: 'settings', label: 'Settings', icon: Settings },
    { tab: 'users', label: 'Access Control', icon: ShieldCheck },
    { tab: 'database', label: 'Database & MongoDB', icon: Database },
    { tab: 'activity', label: 'Activity Logs', icon: Activity }
  ];
  const navOrganization = allOrganizationNav.filter(item => canAccessAdminTab(item.tab, currentUser?.role));

  const isViewportLockedTab = adminTab === 'admin-ai' || adminTab === 'team-chat';

  return (
    <div className="flex h-screen w-full bg-slate-50 font-sans text-slate-900 overflow-hidden">
      {/* Sleek Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 flex flex-col flex-shrink-0 transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="p-5 flex items-center justify-between border-b border-slate-800/80">
          <div className="flex items-center gap-3.5">
            <img
              src="/logo.png"
              alt="NexGen Council"
              className="h-12 w-12 object-contain drop-shadow-md flex-shrink-0"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
            <div>
              <h1 className="text-white font-bold text-base tracking-tight leading-none">NEXGEN</h1>
              <p className="text-slate-400 text-[10px] uppercase tracking-widest mt-1 font-semibold">Council Platform</p>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Sections */}
        <nav className="flex-1 px-4 py-5 space-y-6 overflow-y-auto">
          <div>
            <div className="text-slate-500 text-[11px] uppercase tracking-wider mb-2 px-2 font-bold">
              Management
            </div>
            <div className="space-y-1">
              {navManagement.map(item => {
                const Icon = item.icon;
                const isActive =
                  adminTab === item.tab ||
                  (item.tab === 'official-letters' &&
                    (adminTab === 'appointment-letters' || adminTab === 'recommendation-letters'));
                return (
                  <button
                    key={item.tab}
                    onClick={() => {
                      setAdminTab(item.tab);
                      setSidebarOpen(false);
                    }}
                    className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer text-left font-medium relative ${
                      isActive
                        ? 'bg-blue-600/10 text-blue-400 border border-blue-600/20 font-semibold'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="flex-1">{item.label}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-slate-500 text-[11px] uppercase tracking-wider mb-2 px-2 font-bold">
              Organization
            </div>
            <div className="space-y-1">
              {navOrganization.map(item => {
                const Icon = item.icon;
                const isActive = adminTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    onClick={() => {
                      setAdminTab(item.tab);
                      setSidebarOpen(false);
                    }}
                    className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer text-left font-medium relative ${
                      isActive
                        ? 'bg-blue-600/10 text-blue-400 border border-blue-600/20 font-semibold'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-400' : 'text-slate-400'}`} />
                    <span className="flex-1">{item.label}</span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* User Footer Profile */}
        <div className="p-4 mt-auto border-t border-slate-800 space-y-3">
          <div className="flex items-center gap-3 px-2">
            <div className="w-8 h-8 rounded-full bg-slate-700 overflow-hidden flex items-center justify-center text-white text-xs font-bold shrink-0">
              {currentUser?.avatar ? (
                <img src={currentUser.avatar} alt={currentUser.name} className="w-full h-full object-cover" />
              ) : (
                currentUser?.name?.slice(0, 2).toUpperCase() || 'AD'
              )}
            </div>
            <div className="flex-1 overflow-hidden min-w-0">
              <p className="text-white text-sm font-medium truncate leading-tight">
                {currentUser?.name || 'Alexander Vance'}
              </p>
              <p className="text-slate-500 text-xs truncate mt-0.5">
                {currentUser?.role || 'Super Admin'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setShowMyIdCard(true)}
                className="text-slate-400 hover:text-amber-400 p-1.5 rounded-lg transition-colors cursor-pointer"
                title="My Official Digital Council ID Card"
                aria-label="My Official Digital Council ID Card"
              >
                <Award className="w-4 h-4 text-amber-400" />
              </button>
              <button
                onClick={() => setIsPasswordModalOpen(true)}
                className="text-slate-400 hover:text-amber-400 p-1.5 rounded-lg transition-colors cursor-pointer"
                title="Change My Password"
                aria-label="Change my password"
              >
                <KeyRound className="w-4 h-4" />
              </button>
              <button
                onClick={logout}
                className="text-slate-400 hover:text-rose-400 p-1.5 rounded-lg transition-colors cursor-pointer"
                title="Sign Out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Developer Watermark in Sidebar */}
          <div className="px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-center">
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <Code2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Developed by</span>
              <span className="font-bold text-amber-300">Nisha Aslam</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Area */}
      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Sleek Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-2.5 sm:px-8 flex items-center justify-between flex-shrink-0 z-20 gap-1.5 sm:gap-4 overflow-x-hidden">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="hidden sm:flex items-center gap-2 bg-slate-100 rounded-lg px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Search..."
                className="bg-transparent text-xs sm:text-sm border-none focus:outline-none w-24 sm:w-36 md:w-56 text-slate-600 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Realtime Status Indicator */}
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-slate-600 font-medium">Realtime Live</span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-500 font-mono text-[11px]">
                {lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>

            <button
              onClick={() => triggerRealtimeSync(true)}
              disabled={isSyncing}
              title="Force sync data across server and MongoDB"
              className="hidden md:flex items-center gap-1.5 text-xs text-slate-700 hover:text-blue-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer font-medium disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-600' : 'text-slate-500'}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
            </button>

            <button
              onClick={() => setActivePage('home')}
              className="hidden md:flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <span>Public Website</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </button>

            <button
              onClick={() => setAdminTab('team-chat')}
              className="relative p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
              title="Open Team Chat"
              aria-label="Team Chat"
            >
              <MessageSquare className="w-4 h-4" />
              {totalUnreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 bg-blue-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                </span>
              )}
            </button>

            {notificationPermission === 'default' && (
              <button
                type="button"
                onClick={requestBrowserNotifications}
                className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 sm:px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
                title="Allow browser & background push notifications for Applications and Team Chat"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                <span className="hidden sm:inline">Enable Push</span>
              </button>
            )}

            {notificationPermission === 'granted' && (
              <button
                type="button"
                onClick={() => setNotificationsOpen(prev => !prev)}
                className={`hidden md:flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  backgroundPushActive
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                }`}
                title={
                  backgroundPushActive
                    ? 'Background Web Push is active even when tabs are minimized or closed'
                    : 'Foreground browser alerts are active'
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    backgroundPushActive ? 'bg-emerald-500 animate-pulse' : 'bg-blue-500'
                  }`}
                />
                <span>{backgroundPushActive ? 'Push Active' : 'Alerts On'}</span>
              </button>
            )}

            <button
              ref={notifBellBtnRef}
              type="button"
              onClick={() => {
                setNotificationsOpen(prev => {
                  const next = !prev;
                  if (next && unreadAlertsCount > 0) {
                    markAllAlertsRead();
                  }
                  return next;
                });
              }}
              className={`relative p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
                notificationsOpen
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title="Notifications & Background Push Settings"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {totalAttentionCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 bg-rose-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {totalAttentionCount > 99 ? '99+' : totalAttentionCount}
                </span>
              )}
            </button>

            {canAccessAdminTab('programs', currentUser?.role) && (
              <>
                <div className="h-6 w-[1px] bg-slate-200 mx-0.5 hidden sm:block"></div>
                <button
                  onClick={() => setAdminTab('programs')}
                  className="bg-blue-600 text-white text-xs font-semibold px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New Program</span>
                  <span className="sm:hidden">New</span>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Live Notification Center Popover (rendered outside overflow-x-hidden header) */}
        {notificationsOpen && (
          <div
            ref={notifPanelRef}
            className="fixed top-16 right-3 sm:right-8 z-50 w-[min(94vw,390px)] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
          >
            <div className="px-4 py-3 bg-slate-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-amber-300" />
                <div>
                  <h3 className="text-xs font-bold leading-tight">Notification Center</h3>
                  <p className="text-[10px] text-slate-300">
                    {backgroundPushActive
                      ? 'Background Web Push Active (works in background)'
                      : wsConnected
                      ? 'Live Real-Time Stream Active'
                      : 'Reconnecting live stream...'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
                aria-label="Close notifications"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Permission / Full Tab Helper */}
            {notificationPermission !== 'granted' && (
              <div className="p-3 bg-amber-50 border-b border-amber-200 space-y-2 text-xs">
                <p className="text-amber-950 font-medium leading-snug">
                  {notificationPermission === 'default'
                    ? 'Allow OS notifications so New Applications & Team Chat alerts arrive even when this window is minimized or closed.'
                    : isInIframe
                    ? 'OS notifications are blocked inside this embedded preview frame. Open in a full browser tab to enable background push.'
                    : 'Notifications are blocked in browser site settings. Click the padlock icon near your URL bar to allow.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {notificationPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void requestBrowserNotifications()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Allow Background Push
                    </button>
                  )}
                  {isInIframe && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/admin'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[11px]"
                    >
                      <span>Open Full Tab</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {notificationPermission === 'granted' && !backgroundPushActive && backgroundPushError && (
              <div className="px-3 py-2 bg-blue-50 border-b border-blue-200 text-[11px] text-blue-900 flex items-center justify-between gap-2">
                <span className="leading-snug">{backgroundPushError}</span>
                {isInIframe && (
                  <a
                    href={typeof window !== 'undefined' ? window.location.href : '/admin'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 font-bold underline text-blue-800"
                  >
                    Full Tab
                  </a>
                )}
              </div>
            )}

            {/* Quick Queues Summary */}
            <div className="grid grid-cols-3 gap-1.5 p-2.5 bg-slate-50 border-b border-slate-200 text-center">
              {canAccessAdminTab('applications', currentUser?.role) && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminTab('applications');
                    setNotificationsOpen(false);
                  }}
                  className="p-2 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-indigo-950 tabular-nums">{pendingApplicationsCount}</div>
                  <div className="text-[10px] font-medium text-slate-500 truncate">Volunteer Apps</div>
                </button>
              )}
              {membershipEnabled && canAccessAdminTab('memberships', currentUser?.role) && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminTab('memberships');
                    setNotificationsOpen(false);
                  }}
                  className="p-2 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-bold text-indigo-950 tabular-nums">{pendingMembershipApplicationsCount || 0}</div>
                  <div className="text-[10px] font-medium text-slate-500 truncate">Memberships</div>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAdminTab('team-chat');
                  setNotificationsOpen(false);
                }}
                className="p-2 rounded-xl bg-white hover:bg-blue-50 border border-slate-200 transition-colors cursor-pointer"
              >
                <div className="text-sm font-bold text-blue-700 tabular-nums">{totalUnreadCount}</div>
                <div className="text-[10px] font-medium text-slate-500 truncate">Unread Chat</div>
              </button>
            </div>

            {/* Notification Preferences */}
            <div className="p-3 border-b border-slate-200 space-y-2.5 text-xs bg-white">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">New Application Alerts</span>
                <button
                  type="button"
                  onClick={() => setNotifyApplications(!notifyApplications)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors cursor-pointer ${
                    notifyApplications
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                  }`}
                >
                  {notifyApplications ? 'Active' : 'Off'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700">Team Chat Alerts</span>
                <select
                  value={notifyMode}
                  onChange={e => setNotifyMode(e.target.value as ChatNotifyMode)}
                  className="text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 cursor-pointer"
                >
                  <option value="all">All Messages</option>
                  <option value="mentions">@Mentions &amp; DMs</option>
                  <option value="muted">Muted</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 hover:text-slate-900 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-700" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{soundEnabled ? 'Sound On' : 'Sound Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void testNotificationAlert()}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-indigo-950 hover:bg-indigo-900 px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5 text-amber-300" />
                  <span>Test Push &amp; Sound</span>
                </button>
              </div>
            </div>

            {/* Recent Alerts Feed */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white">
              <div className="px-3.5 py-2 bg-slate-50/80 flex items-center justify-between sticky top-0 border-b border-slate-100">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Recent Real-Time Alerts
                </span>
                {recentAlerts.length > 0 && (
                  <button
                    type="button"
                    onClick={clearRecentAlerts}
                    className="text-[10px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              {recentAlerts.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-xs space-y-1.5">
                  <Inbox className="w-6 h-6 mx-auto text-slate-300" />
                  <p className="font-medium text-slate-500">No new alerts yet this session</p>
                  <p className="text-[11px]">
                    New volunteer, membership, and program applications plus incoming Team Chat messages will appear here live.
                  </p>
                </div>
              ) : (
                recentAlerts.map(alert => (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => {
                      setAdminTab(alert.adminTab as AdminTab);
                      if (alert.roomId) {
                        void selectRoom(alert.roomId);
                      }
                      markAllAlertsRead();
                      setNotificationsOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <span
                      className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                        alert.kind === 'team-chat'
                          ? 'bg-blue-500'
                          : alert.kind === 'membership'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">{alert.title}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(alert.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">{alert.body}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Scrollable Dashboard Body (Viewport-locked for Admin AI & Team Chat) */}
        <div
          className={
            isViewportLockedTab
              ? 'flex-1 p-3 sm:p-5 overflow-hidden flex flex-col min-h-0'
              : 'flex-1 p-4 sm:p-8 overflow-y-auto flex flex-col justify-between'
          }
        >
          <div
            className={
              isViewportLockedTab
                ? 'max-w-7xl mx-auto w-full flex-1 min-h-0 flex flex-col gap-3'
                : 'max-w-7xl mx-auto w-full space-y-5'
            }
          >
            {/* Global Admin Notification Permission Banner (outside Team Chat which has its own tailored banner) */}
            {!isViewportLockedTab && !dismissedNotifBanner && notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
              <div
                className={`shrink-0 rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                  notificationPermission === 'denied'
                    ? 'border-rose-200 bg-rose-50 text-rose-950'
                    : 'border-indigo-200 bg-gradient-to-r from-indigo-50 via-blue-50/70 to-amber-50 text-slate-900'
                }`}
              >
                <div className="flex items-start sm:items-center gap-2.5">
                  <BellRing
                    className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
                      notificationPermission === 'denied' ? 'text-rose-600' : 'text-indigo-700 animate-bounce'
                    }`}
                  />
                  <span>
                    {notificationPermission === 'default' ? (
                      <>
                        <strong>Enable Real-Time &amp; Background Notifications:</strong> Allow notifications to receive instant OS alerts for every <strong>New Application</strong> and <strong>Team Chat</strong> message—even when minimized or closed.
                      </>
                    ) : isInIframe ? (
                      <>
                        <strong>Preview Frame Blocked Notification Permission:</strong> Open the console in a full browser tab to enable background OS push notifications, or rely on live in-app sounds and toast alerts here.
                      </>
                    ) : (
                      <>
                        <strong>Browser Notifications Are Blocked:</strong> Click the padlock icon in your browser address bar and set <strong>Notifications</strong> to <strong>Allow</strong> for live New Application &amp; Team Chat alerts.
                      </>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {notificationPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void requestBrowserNotifications()}
                      className="px-3.5 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer transition-colors"
                    >
                      Allow Notifications Now
                    </button>
                  )}
                  {isInIframe && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/admin'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold"
                    >
                      <span>Open Full Tab</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDismissedNotifBanner(true)}
                    className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                    aria-label="Dismiss notification prompt"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {currentUser && !currentUser.twoFactorEnabled && !dismissed2faReminder && (
              <div className="shrink-0 rounded-2xl border border-amber-300/80 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    <strong>Recommended Security Step:</strong> Enable Two-Factor Authentication (2FA) to protect your staff account with Google Authenticator.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsPasswordModalOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white font-semibold cursor-pointer transition-colors"
                  >
                    Enable 2FA Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissed2faReminder(true)}
                    className="px-2 py-1 text-amber-800 hover:text-amber-950 cursor-pointer"
                    aria-label="Dismiss 2FA reminder"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
            {isViewportLockedTab ? (
              <div className="flex-1 min-h-0 flex flex-col">{children}</div>
            ) : (
              children
            )}
          </div>

          {/* Admin Workspace Footer */}
          {!isViewportLockedTab && (
            <footer className="max-w-7xl mx-auto w-full mt-12 pt-6 pb-2 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
              <p>© {new Date().getFullYear()} NexGen Council Administrative Console. All rights reserved.</p>
              <div className="flex items-center gap-2 text-slate-500">
                <span>Session Auto-Lock: 30m</span>
                <span aria-hidden="true">·</span>
                <span>
                  Platform Developed by <strong className="font-semibold text-slate-900">Nisha Aslam</strong>
                </span>
              </div>
            </footer>
          )}
        </div>
      </main>

      {/* Account Profile Security Modal (2FA & Password Rotation) */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 text-indigo-950">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-lg text-slate-900 leading-none">
                    Account Security &amp; 2FA
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Google Authenticator protection &amp; password rotation
                  </span>
                </div>
              </div>
              <button
                onClick={() => setIsPasswordModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <TwoFactorSettingsCard variant="modal" />

            <form onSubmit={handleChangeOwnPassword} className="space-y-4 text-xs pt-2 border-t border-slate-100">
              <div className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                Update Account Password
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Current Password *
                </label>
                <div className="relative">
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    required
                    value={pwdForm.currentPassword}
                    onChange={e => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                    placeholder="Enter your current password"
                    className="w-full px-3 py-2.5 pr-9 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-900/20 text-slate-900 font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwdFields(!showPwdFields)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  New Password * (Min 8 chars)
                </label>
                <input
                  type={showPwdFields ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={pwdForm.newPassword}
                  onChange={e => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                  placeholder="Use letters, numbers & symbols"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-900/20 text-slate-900 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1">
                  Confirm New Password *
                </label>
                <input
                  type={showPwdFields ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={pwdForm.confirmPassword}
                  onChange={e => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-900/20 text-slate-900 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-5 py-2.5 bg-indigo-950 text-white rounded-xl font-bold hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                  <span>{savingPwd ? 'Updating...' : 'Update Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Council ID Card Modal for Staff / Admin */}
      {showMyIdCard && currentUser && (
        <VolunteerIdCardModal
          volunteer={{
            id: currentUser.id || 'staff_exec',
            fullName: currentUser.name || currentUser.username || 'Council Executive Officer',
            email: currentUser.email,
            assignedRole: (currentUser.role || 'Executive Member').replace(/_/g, ' '),
            city: 'National Secretariat',
            joinedDate: currentUser.createdAt || '2026-01-01',
            status: 'Active',
            membershipTier: 'Executive Council Member',
            avatar: currentUser.avatar,
            hoursContributed: 120
          }}
          isAdmin={true}
          onClose={() => setShowMyIdCard(false)}
        />
      )}
    </div>
  );
};
