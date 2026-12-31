import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import {
  User,
  VolunteerApplication,
  Volunteer,
  Program,
  EventItem,
  NewsItem,
  TeamMember,
  GalleryItem,
  FaqItem,
  ContactMessage,
  WebsiteSettings,
  DashboardStats,
  ActivityLog
} from '../types.ts';
import { getInMemoryAuthToken, setInMemoryAuthToken } from '../lib/api.ts';

export type ActivePage =
  | 'home'
  | 'about'
  | 'programs'
  | 'events'
  | 'news'
  | 'gallery'
  | 'team'
  | 'volunteer'
  | 'volunteer-apply'
  | 'apply'
  | 'membership'
  | 'membership-apply'
  | 'track'
  | 'track-application'
  | 'contact'
  | 'donate'
  | 'faq'
  | 'terms'
  | 'privacy'
  | 'cookies'
  | 'safeguarding'
  | 'donation-policy'
  | 'disclaimer'
  | 'admin-login'
  | 'admin'
  | 'room'
  | 'meetings'
  | '404';

export type AdminTab =
  | 'dashboard'
  | 'admin-ai'
  | 'analytics'
  | 'applications'
  | 'designation-applications'
  | 'volunteers'
  | 'memberships'
  | 'payments'
  | 'donations'
  | 'id-cards'
  | 'official-letters'
  | 'certificates'
  | 'appointment-letters'
  | 'recommendation-letters'
  | 'programs'
  | 'events'
  | 'news'
  | 'team'
  | 'gallery'
  | 'faqs'
  | 'contacts'
  | 'email'
  | 'settings'
  | 'users'
  | 'activity'
  | 'database'
  | 'meetings'
  | 'team-chat'
  | 'short-links'
  | 'drafts';

interface Toast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface LoginResult {
  ok: boolean;
  requires2FA?: boolean;
  temp2faToken?: string;
  userPreview?: { name: string; email: string };
  expired?: boolean;
  error?: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
}

export function normalizeUserRole(role?: string): string {
  if (!role) return '';
  const s = role.toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'SUPERADMIN') return 'SUPER_ADMIN';
  if (s === 'EDITOR') return 'CONTENT_MANAGER';
  return s;
}

export function canAccessAdminTab(tab: AdminTab, role?: string): boolean {
  const norm = normalizeUserRole(role);
  if (!norm) return false;
  if (tab === 'team-chat' || tab === 'short-links') {
    return ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR', 'MEETING_HOST', 'VIEWER'].includes(norm);
  }
  if (norm === 'SUPER_ADMIN') return true;
  if (norm === 'ADMIN') {
    return tab !== 'users' && tab !== 'database';
  }
  if (norm === 'VOLUNTEER_MANAGER') {
    return ['dashboard', 'meetings', 'analytics', 'applications', 'designation-applications', 'volunteers', 'memberships', 'payments', 'donations', 'id-cards', 'official-letters', 'certificates', 'appointment-letters', 'recommendation-letters', 'contacts', 'email', 'activity', 'short-links'].includes(tab);
  }
  if (norm === 'CONTENT_MANAGER') {
    return ['dashboard', 'drafts', 'meetings', 'analytics', 'programs', 'events', 'news', 'team', 'gallery', 'faqs', 'donations', 'contacts', 'email', 'settings', 'activity', 'short-links', 'certificates'].includes(tab);
  }
  if (norm === 'COMMUNICATIONS_OFFICER') {
    return ['dashboard', 'drafts', 'contacts', 'email', 'news', 'gallery', 'faqs', 'analytics', 'activity', 'short-links'].includes(tab);
  }
  if (norm === 'EVENT_COORDINATOR') {
    return ['dashboard', 'drafts', 'programs', 'events', 'gallery', 'meetings', 'analytics', 'activity', 'short-links', 'certificates'].includes(tab);
  }
  if (norm === 'MEETING_HOST') {
    return ['dashboard', 'meetings', 'analytics', 'activity', 'short-links'].includes(tab);
  }
  if (norm === 'VIEWER') {
    return ['dashboard', 'analytics', 'designation-applications', 'memberships', 'payments', 'donations', 'id-cards', 'official-letters', 'certificates', 'appointment-letters', 'recommendation-letters', 'activity'].includes(tab);
  }
  return false;
}

export function parsePathname(pathname: string, hash?: string): {
  page: ActivePage;
  programSlug?: string;
  eventSlug?: string;
  newsSlug?: string;
  meetingCode?: string;
  gallerySlug?: string;
  adminTab?: AdminTab;
} {
  let clean = pathname.split('?')[0].replace(/\/$/, '').toLowerCase() || '/';

  // Support hash routing fallback for admin and meeting direct links
  if ((clean === '/' || clean === '') && hash) {
    const cleanHash = hash.replace(/^#\/?/, '/').split('?')[0].replace(/\/$/, '').toLowerCase();
    if (cleanHash === '/admin' || cleanHash.startsWith('/admin/') || cleanHash === '/admin-login' || cleanHash === '/login') {
      clean = cleanHash;
    } else if (cleanHash.startsWith('/meeting/') || cleanHash.startsWith('/room/') || cleanHash.startsWith('/meet/')) {
      clean = cleanHash;
    }
  }

  if (clean === '/' || clean === '/home') return { page: 'home' };
  if (clean === '/about' || clean === '/about-us') return { page: 'about' };
  if (clean === '/programs') return { page: 'programs' };
  if (clean.startsWith('/programs/')) {
    const rawSlug = clean.replace('/programs/', '');
    const isDirectForm = rawSlug.endsWith('/form') || rawSlug.endsWith('/register');
    const slug = rawSlug.replace(/\/form$/, '').replace(/\/register$/, '');
    if (isDirectForm) {
      try {
        sessionStorage.setItem('nexgen_focus_program_registration', slug);
      } catch {}
    }
    return { page: 'programs', programSlug: slug };
  }
  if (clean === '/events' || clean === '/upcoming-events') return { page: 'events' };
  if (clean.startsWith('/events/')) {
    const rawSlug = clean.replace('/events/', '');
    const isDirectForm = rawSlug.endsWith('/form') || rawSlug.endsWith('/register');
    const slug = rawSlug.replace(/\/form$/, '').replace(/\/register$/, '');
    if (isDirectForm) {
      try {
        sessionStorage.setItem('nexgen_focus_event_registration', slug);
      } catch {}
    }
    return { page: 'events', eventSlug: slug };
  }
  if (clean === '/news' || clean === '/news-and-updates') return { page: 'news' };
  if (clean.startsWith('/news/')) {
    return { page: 'news', newsSlug: clean.replace('/news/', '') };
  }
  if (clean === '/gallery') return { page: 'gallery' };
  if (clean.startsWith('/gallery/')) {
    return { page: 'gallery', gallerySlug: clean.replace('/gallery/', '') };
  }
  if (clean === '/team' || clean === '/leadership') return { page: 'team' };
  if (clean === '/volunteer' || clean === '/volunteer-with-us' || clean === '/volunteer-apply') return { page: 'volunteer' };
  if (clean === '/apply' || clean === '/apply-designation' || clean === '/designation-apply') return { page: 'apply' };
  if (clean === '/membership' || clean === '/membership-apply' || clean === '/join-membership') return { page: 'membership' };
  if (clean === '/track' || clean === '/track-application') return { page: 'track' };
  if (clean === '/contact' || clean === '/contact-us') return { page: 'contact' };
  if (clean === '/donate' || clean === '/donation' || clean === '/support-us') return { page: 'donate' };
  if (clean === '/faq' || clean === '/faqs' || clean === '/help') return { page: 'faq' };
  if (clean === '/terms' || clean === '/terms-and-conditions' || clean === '/license' || clean === '/terms-of-service') return { page: 'terms' };
  if (clean === '/privacy' || clean === '/privacy-policy' || clean === '/data-protection') return { page: 'privacy' };
  if (clean === '/cookies' || clean === '/cookie-policy') return { page: 'cookies' };
  if (clean === '/safeguarding' || clean === '/safeguarding-policy' || clean === '/code-of-conduct' || clean === '/protection-policy') return { page: 'safeguarding' };
  if (clean === '/donation-policy' || clean === '/refund-policy' || clean === '/donations-policy' || clean === '/payment-policy') return { page: 'donation-policy' };
  if (clean === '/disclaimer' || clean === '/legal' || clean === '/legal-disclaimer' || clean === '/governance-notice') return { page: 'disclaimer' };
  if (clean === '/admin-login' || clean === '/login') return { page: 'admin-login' };
  if (clean === '/admin/drafts') return { page: 'admin', adminTab: 'drafts' };
  if (clean === '/admin/admin-ai') return { page: 'admin', adminTab: 'admin-ai' };
  if (clean === '/admin/meetings') return { page: 'admin', adminTab: 'meetings' };
  if (clean === '/admin/memberships') return { page: 'admin', adminTab: 'memberships' };
  if (clean === '/admin/payments') return { page: 'admin', adminTab: 'payments' };
  if (clean === '/admin/donations') return { page: 'admin', adminTab: 'donations' };
  if (clean === '/admin/id-cards') return { page: 'admin', adminTab: 'id-cards' };
  if (clean === '/admin/official-letters' || clean === '/admin/appointment-letters' || clean === '/admin/recommendation-letters') {
    return { page: 'admin', adminTab: 'official-letters' };
  }
  if (clean === '/admin/certificates') return { page: 'admin', adminTab: 'certificates' };
  if (clean === '/admin/designations' || clean === '/admin/designation-applications') return { page: 'admin', adminTab: 'designation-applications' };
  if (clean === '/admin/team-chat' || clean === '/admin/chat') return { page: 'admin', adminTab: 'team-chat' };
  if (clean === '/admin' || clean.startsWith('/admin/')) return { page: 'admin' };
  if (clean === '/meetings' || clean === '/meeting' || clean === '/meet') return { page: 'meetings' };
  if (clean.startsWith('/meeting/')) {
    return { page: 'room', meetingCode: clean.replace('/meeting/', '') };
  }
  if (clean.startsWith('/room/')) {
    return { page: 'room', meetingCode: clean.replace('/room/', '') };
  }
  if (clean.startsWith('/meet/')) {
    return { page: 'room', meetingCode: clean.replace('/meet/', '') };
  }
  return { page: '404' };
}

export function getPathForPage(
  page: ActivePage,
  programSlug?: string | null,
  eventSlug?: string | null,
  newsSlug?: string | null,
  meetingCode?: string | null,
  gallerySlug?: string | null
): string {
  if (page === 'home') return '/';
  if (page === 'about') return '/about';
  if (page === 'programs') return programSlug ? `/programs/${programSlug}` : '/programs';
  if (page === 'events') return eventSlug ? `/events/${eventSlug}` : '/events';
  if (page === 'news') return newsSlug ? `/news/${newsSlug}` : '/news';
  if (page === 'gallery') return gallerySlug ? `/gallery/${gallerySlug}` : '/gallery';
  if (page === 'team') return '/team';
  if (page === 'volunteer' || page === 'volunteer-apply') return '/volunteer';
  if (page === 'apply') return '/apply';
  if (page === 'membership' || page === 'membership-apply') return '/membership';
  if (page === 'track') return '/track';
  if (page === 'contact') return '/contact';
  if (page === 'donate') return '/donate';
  if (page === 'faq') return '/faq';
  if (page === 'terms') return '/terms';
  if (page === 'privacy') return '/privacy';
  if (page === 'cookies') return '/cookies';
  if (page === 'safeguarding') return '/safeguarding';
  if (page === 'donation-policy') return '/donation-policy';
  if (page === 'disclaimer') return '/disclaimer';
  if (page === 'admin-login') return '/admin-login';
  if (page === 'admin') return '/admin';
  if (page === 'meetings') return '/meetings';
  if (page === 'room') return meetingCode ? `/meeting/${meetingCode}` : '/meetings';
  return '/404';
}

interface AppContextType {
  // Navigation
  activePage: ActivePage;
  setActivePage: (page: ActivePage, slug?: string | null) => void;
  adminTab: AdminTab;
  setAdminTab: (tab: AdminTab) => void;
  selectedProgramSlug: string | null;
  setSelectedProgramSlug: (slug: string | null) => void;
  selectedEventSlug: string | null;
  setSelectedEventSlug: (slug: string | null) => void;
  selectedNewsSlug: string | null;
  setSelectedNewsSlug: (slug: string | null) => void;
  selectedMeetingCode: string | null;
  setSelectedMeetingCode: (code: string | null) => void;
  selectedGallerySlug: string | null;
  setSelectedGallerySlug: (slug: string | null) => void;

  // Auth
  currentUser: User | null;
  authToken: string | null;
  login: (username: string, password: string, cfTurnstileToken?: string) => Promise<LoginResult>;
  setupInitialAdmin: (payload: {
    username: string;
    password: string;
    email?: string;
    name?: string;
  }) => Promise<LoginResult>;
  verifyTwoFactorLogin: (temp2faToken: string, code: string) => Promise<LoginResult>;
  updateCurrentUser: (user: User) => void;
  logout: () => Promise<void>;
  isLoadingAuth: boolean;

  // Global Toast
  toasts: Toast[];
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;

  // Public & General Data
  settings: WebsiteSettings | null;
  programs: Program[];
  events: EventItem[];
  news: NewsItem[];
  team: TeamMember[];
  gallery: GalleryItem[];
  faqs: FaqItem[];
  isLoadingPublicData: boolean;
  refreshData: () => Promise<void>;

  // Real-time State
  isSyncing: boolean;
  lastSyncTime: Date;
  pendingApplicationsCount: number;
  pendingMembershipApplicationsCount: number;
  pendingPaymentsCount: number;
  pendingDonationsCount: number;
  unreadContactsCount: number;
  draftsCount: number;
  triggerRealtimeSync: (forceFullRefresh?: boolean) => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const DEDICATED_ADMIN_TAB_PATHS: Partial<Record<AdminTab, string>> = {
  drafts: '/admin/drafts',
  'admin-ai': '/admin/admin-ai',
  meetings: '/admin/meetings',
  memberships: '/admin/memberships',
  payments: '/admin/payments',
  donations: '/admin/donations',
  'id-cards': '/admin/id-cards',
  'official-letters': '/admin/official-letters',
  certificates: '/admin/certificates',
  'appointment-letters': '/admin/official-letters',
  'recommendation-letters': '/admin/official-letters',
  'team-chat': '/admin/team-chat'
};

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialNav = typeof window !== 'undefined'
    ? parsePathname(window.location.pathname, window.location.hash)
    : { page: 'home' as ActivePage };
  const [activePage, setActivePageState] = useState<ActivePage>(initialNav.page);
  const [adminTab, setAdminTabState] = useState<AdminTab>(initialNav.adminTab || 'dashboard');
  const setAdminTab = useCallback((tab: AdminTab) => {
    setAdminTabState(tab);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
      const targetUrl = DEDICATED_ADMIN_TAB_PATHS[tab] || '/admin';
      if (window.location.pathname !== targetUrl) {
        window.history.pushState(null, '', targetUrl);
      }
    }
  }, []);
  const [selectedProgramSlug, setSelectedProgramSlug] = useState<string | null>(initialNav.programSlug || null);
  const [selectedEventSlug, setSelectedEventSlug] = useState<string | null>(initialNav.eventSlug || null);
  const [selectedNewsSlug, setSelectedNewsSlug] = useState<string | null>(initialNav.newsSlug || null);
  const [selectedMeetingCode, setSelectedMeetingCode] = useState<string | null>(initialNav.meetingCode || null);
  const [selectedGallerySlug, setSelectedGallerySlug] = useState<string | null>(initialNav.gallerySlug || null);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);

  // Synchronize browser history / popstate / hashchange
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parsePathname(window.location.pathname, window.location.hash);
      setActivePageState(parsed.page);
      if (parsed.adminTab) setAdminTabState(parsed.adminTab);
      else if (parsed.page === 'admin') setAdminTabState('dashboard');
      setSelectedProgramSlug(parsed.programSlug || null);
      setSelectedEventSlug(parsed.eventSlug || null);
      setSelectedNewsSlug(parsed.newsSlug || null);
      setSelectedMeetingCode(parsed.meetingCode || null);
      setSelectedGallerySlug(parsed.gallerySlug || null);
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  const setActivePage = (page: ActivePage, slug?: string | null) => {
    setActivePageState(page);

    let pSlug = selectedProgramSlug;
    let eSlug = selectedEventSlug;
    let nSlug = selectedNewsSlug;
    let mCode = selectedMeetingCode;
    let gSlug = selectedGallerySlug;

    if (page === 'programs') {
      pSlug = slug !== undefined ? slug : null;
      setSelectedProgramSlug(pSlug);
      setSelectedEventSlug(null);
      setSelectedNewsSlug(null);
      setSelectedMeetingCode(null);
      setSelectedGallerySlug(null);
    } else if (page === 'events') {
      eSlug = slug !== undefined ? slug : null;
      setSelectedEventSlug(eSlug);
      setSelectedProgramSlug(null);
      setSelectedNewsSlug(null);
      setSelectedMeetingCode(null);
      setSelectedGallerySlug(null);
    } else if (page === 'news') {
      nSlug = slug !== undefined ? slug : null;
      setSelectedNewsSlug(nSlug);
      setSelectedProgramSlug(null);
      setSelectedEventSlug(null);
      setSelectedMeetingCode(null);
      setSelectedGallerySlug(null);
    } else if (page === 'gallery') {
      gSlug = slug !== undefined ? slug : null;
      setSelectedGallerySlug(gSlug);
      setSelectedProgramSlug(null);
      setSelectedEventSlug(null);
      setSelectedNewsSlug(null);
      setSelectedMeetingCode(null);
    } else if (page === 'room') {
      mCode = slug !== undefined ? slug : null;
      setSelectedMeetingCode(mCode);
      setSelectedProgramSlug(null);
      setSelectedEventSlug(null);
      setSelectedNewsSlug(null);
      setSelectedGallerySlug(null);
    } else {
      setSelectedProgramSlug(null);
      setSelectedEventSlug(null);
      setSelectedNewsSlug(null);
      setSelectedMeetingCode(null);
      setSelectedGallerySlug(null);
      pSlug = null;
      eSlug = null;
      nSlug = null;
      mCode = null;
      gSlug = null;
    }

    if (typeof window !== 'undefined') {
      const targetUrl = getPathForPage(page, pSlug, eSlug, nSlug, mCode, gSlug);
      if (window.location.pathname !== targetUrl) {
        window.history.pushState(null, '', targetUrl);
      }
    }
  };

  const [toasts, setToasts] = useState<Toast[]>([]);

  const initialBootstrap =
    typeof window !== 'undefined' ? (window as any).__NEXGEN_PUBLIC_BOOTSTRAP__ || null : null;

  const [settings, setSettings] = useState<WebsiteSettings | null>(initialBootstrap?.settings || null);
  const [programs, setPrograms] = useState<Program[]>(
    Array.isArray(initialBootstrap?.programs) ? initialBootstrap.programs : []
  );
  const [events, setEvents] = useState<EventItem[]>(
    Array.isArray(initialBootstrap?.events) ? initialBootstrap.events : []
  );
  const [news, setNews] = useState<NewsItem[]>(
    Array.isArray(initialBootstrap?.news) ? initialBootstrap.news : []
  );
  const [team, setTeam] = useState<TeamMember[]>(
    Array.isArray(initialBootstrap?.team) ? initialBootstrap.team : []
  );
  const [gallery, setGallery] = useState<GalleryItem[]>(
    Array.isArray(initialBootstrap?.gallery) ? initialBootstrap.gallery : []
  );
  const [faqs, setFaqs] = useState<FaqItem[]>(
    Array.isArray(initialBootstrap?.faqs) ? initialBootstrap.faqs : []
  );
  const [isLoadingPublicData, setIsLoadingPublicData] = useState<boolean>(!initialBootstrap);

  // Real-time Sync State
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date>(new Date());
  const [pendingApplicationsCount, setPendingApplicationsCount] = useState<number>(0);
  const [pendingMembershipApplicationsCount, setPendingMembershipApplicationsCount] = useState<number>(0);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState<number>(0);
  const [pendingDonationsCount, setPendingDonationsCount] = useState<number>(0);
  const [unreadContactsCount, setUnreadContactsCount] = useState<number>(0);
  const [draftsCount, setDraftsCount] = useState<number>(0);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const addToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  }, [removeToast]);

  const triggerRealtimeSync = async (forceFullRefresh: boolean | any = false) => {
    const isExplicit = forceFullRefresh === true;
    if (isExplicit) {
      setIsSyncing(true);
    }
    try {
      // Only re-fetch full public collections when explicitly requested by admin
      if (isExplicit) {
        await refreshData();
      }
      // Lightweight background badge counters
      if (currentUser) {
        const token = getInMemoryAuthToken();
        const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/analytics', { headers, credentials: 'include' });
        if (res.ok) {
          const stats = await res.json();
          if (typeof stats.pendingApplications === 'number') {
            setPendingApplicationsCount(stats.pendingApplications);
          }
          if (typeof stats.pendingMembershipApplications === 'number') {
            setPendingMembershipApplicationsCount(stats.pendingMembershipApplications);
          }
          if (typeof stats.pendingPayments === 'number') {
            setPendingPaymentsCount(stats.pendingPayments);
          }
          if (typeof stats.pendingDonations === 'number') {
            setPendingDonationsCount(stats.pendingDonations);
          }
          if (typeof stats.unreadInquiries === 'number') {
            setUnreadContactsCount(stats.unreadInquiries);
          }
          if (typeof stats.totalDrafts === 'number') {
            setDraftsCount(stats.totalDrafts);
          }
        }
      }
      setLastSyncTime(new Date());
    } catch {
      // ignore
    } finally {
      if (isExplicit) {
        setIsSyncing(false);
      }
    }
  };

  // Background Notification Badge Poller (quiet, non-destructive every 25 seconds)
  useEffect(() => {
    if (!currentUser) return;
    triggerRealtimeSync(false);

    const interval = setInterval(() => {
      triggerRealtimeSync(false);
    }, 25000);

    return () => clearInterval(interval);
  }, [currentUser]);

  // Fetch Public Data
  const refreshData = async () => {
    try {
      const token = getInMemoryAuthToken();
      const authHeaders: Record<string, string> = {};
      if (token) authHeaders['Authorization'] = `Bearer ${token}`;

      const [settingsRes, programsRes, eventsRes, newsRes, teamRes, galleryRes, faqsRes] = await Promise.all([
        fetch('/api/settings').then(r => r.json()).catch(() => null),
        fetch('/api/programs', { headers: authHeaders, credentials: 'include' }).then(r => r.json()).catch(() => []),
        fetch('/api/events', { headers: authHeaders, credentials: 'include' }).then(r => r.json()).catch(() => []),
        fetch('/api/news', { headers: authHeaders, credentials: 'include' }).then(r => r.json()).catch(() => []),
        fetch('/api/team', { headers: authHeaders, credentials: 'include' }).then(r => r.json()).catch(() => []),
        fetch('/api/gallery').then(r => r.json()).catch(() => []),
        fetch('/api/faqs', { headers: authHeaders, credentials: 'include' }).then(r => r.json()).catch(() => [])
      ]);

      if (settingsRes) setSettings(settingsRes);
      if (Array.isArray(programsRes)) setPrograms(programsRes);
      if (Array.isArray(eventsRes)) setEvents(eventsRes);
      if (Array.isArray(newsRes)) setNews(newsRes);
      if (Array.isArray(teamRes)) setTeam(teamRes);
      if (Array.isArray(galleryRes)) setGallery(galleryRes);
      if (Array.isArray(faqsRes)) setFaqs(faqsRes);
    } catch (err) {
      console.error('Error loading initial data:', err);
    } finally {
      setIsLoadingPublicData(false);
    }
  };

  // Check Auth Session
  const checkSession = async () => {
    setIsLoadingAuth(true);
    try {
      // Scrub any legacy localStorage token from prior builds
      setInMemoryAuthToken(getInMemoryAuthToken());
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      const token = getInMemoryAuthToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/auth/session', { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          if (data.token) {
            setInMemoryAuthToken(data.token);
            setAuthToken(data.token);
          }
          setCurrentUser(data.user);
        } else {
          setCurrentUser(null);
        }
      } else {
        setCurrentUser(null);
      }
    } catch {
      setCurrentUser(null);
    } finally {
      setIsLoadingAuth(false);
    }
  };

  useEffect(() => {
    checkSession();
    refreshData();
  }, []);

  // Automatically log out immediately if backend rejects a session with 401 (revoked/expired)
  useEffect(() => {
    const handleUnauthorized = () => {
      setInMemoryAuthToken(null);
      setAuthToken(null);
      setCurrentUser(prev => {
        if (prev) {
          addToast('Your admin session expired or was revoked. Please sign in again.', 'error');
        }
        return null;
      });
      setActivePageState(prev => (prev === 'admin' ? 'admin-login' : prev));
    };

    window.addEventListener('ng:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('ng:unauthorized', handleUnauthorized);
  }, []);

  // Idle Inactivity Auto-Logout (30 minutes of inactivity while logged into Admin)
  useEffect(() => {
    if (!currentUser || activePage !== 'admin') return;

    const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
    let idleTimer: ReturnType<typeof setTimeout>;
    let lastReset = Date.now();

    const triggerIdleLogout = async () => {
      try {
        const token = getInMemoryAuthToken();
        const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        await fetch('/api/auth/logout', { method: 'POST', headers, credentials: 'include' });
      } catch {
        // ignore
      }
      setInMemoryAuthToken(null);
      setAuthToken(null);
      setCurrentUser(null);
      addToast('Signed out automatically after 30 minutes of inactivity for security.', 'info');
      setActivePage('admin-login');
    };

    const resetTimer = () => {
      const now = Date.now();
      if (now - lastReset < 5000) return; // Throttle event churn
      lastReset = now;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(triggerIdleLogout, IDLE_TIMEOUT_MS);
    };

    idleTimer = setTimeout(triggerIdleLogout, IDLE_TIMEOUT_MS);
    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'] as const;
    events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      clearTimeout(idleTimer);
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, activePage]);

  const updateCurrentUser = (user: User) => {
    setCurrentUser(user);
  };

  const login = async (
    username: string,
    password: string,
    cfTurnstileToken?: string
  ): Promise<LoginResult> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          cfTurnstileToken: cfTurnstileToken || undefined
        }),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'Login failed. Please verify your credentials.';
        addToast(errMsg, 'error');
        return {
          ok: false,
          error: errMsg,
          retryAfterSeconds: typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
          attemptsRemaining: typeof data.attemptsRemaining === 'number' ? data.attemptsRemaining : undefined
        };
      }

      if (data.requires2FA && data.temp2faToken) {
        return {
          ok: true,
          requires2FA: true,
          temp2faToken: data.temp2faToken,
          userPreview: data.userPreview
        };
      }

      setInMemoryAuthToken(data.token || null);
      setAuthToken(data.token || null);
      setCurrentUser(data.user);
      addToast(`Welcome back, ${data.user.name}!`, 'success');
      setActivePage('admin');
      return { ok: true };
    } catch (err: any) {
      const errMsg = err.message || 'Connection error';
      addToast(errMsg, 'error');
      return { ok: false, error: errMsg };
    }
  };

  const setupInitialAdmin = async (payload: {
    username: string;
    password: string;
    email?: string;
    name?: string;
  }): Promise<LoginResult> => {
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify(payload),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'Could not complete administrator setup.';
        addToast(errMsg, 'error');
        return { ok: false, error: errMsg };
      }

      setInMemoryAuthToken(data.token || null);
      setAuthToken(data.token || null);
      setCurrentUser(data.user);
      addToast(`Administrator account @${data.user.username} provisioned!`, 'success');
      setActivePage('admin');
      return { ok: true };
    } catch (err: any) {
      const errMsg = err.message || 'Connection error';
      addToast(errMsg, 'error');
      return { ok: false, error: errMsg };
    }
  };

  const verifyTwoFactorLogin = async (temp2faToken: string, code: string): Promise<LoginResult> => {
    try {
      const res = await fetch('/api/auth/2fa/verify-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ temp2faToken, code }),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'Invalid verification code.';
        addToast(errMsg, 'error');
        return {
          ok: false,
          error: errMsg,
          expired: Boolean(data.expired),
          attemptsRemaining: typeof data.attemptsRemaining === 'number' ? data.attemptsRemaining : undefined
        };
      }

      setInMemoryAuthToken(data.token || null);
      setAuthToken(data.token || null);
      setCurrentUser(data.user);
      if (data.usedBackupCode) {
        addToast(
          `Signed in with backup recovery code (${data.backupCodesRemaining ?? 0} remaining).`,
          'info'
        );
      } else {
        addToast(`Welcome back, ${data.user.name}!`, 'success');
      }
      setActivePage('admin');
      return { ok: true };
    } catch (err: any) {
      const errMsg = err.message || 'Connection error';
      addToast(errMsg, 'error');
      return { ok: false, error: errMsg };
    }
  };

  const logout = async () => {
    try {
      const token = getInMemoryAuthToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      await fetch('/api/auth/logout', { method: 'POST', headers, credentials: 'include' });
    } catch {
      // ignore
    }
    setInMemoryAuthToken(null);
    setAuthToken(null);
    setCurrentUser(null);
    addToast('You have been securely logged out.', 'info');
    setActivePage('home');
  };

  return (
    <AppContext.Provider
      value={{
        activePage,
        setActivePage,
        adminTab,
        setAdminTab,
        selectedProgramSlug,
        setSelectedProgramSlug,
        selectedEventSlug,
        setSelectedEventSlug,
        selectedNewsSlug,
        setSelectedNewsSlug,
        selectedMeetingCode,
        setSelectedMeetingCode,
        selectedGallerySlug,
        setSelectedGallerySlug,
        currentUser,
        authToken,
        login,
        setupInitialAdmin,
        verifyTwoFactorLogin,
        updateCurrentUser,
        logout,
        isLoadingAuth,
        toasts,
        addToast,
        removeToast,
        settings,
        programs,
        events,
        news,
        team,
        gallery,
        faqs,
        isLoadingPublicData,
        refreshData,
        isSyncing,
        lastSyncTime,
        pendingApplicationsCount,
        pendingMembershipApplicationsCount,
        pendingPaymentsCount,
        pendingDonationsCount,
        unreadContactsCount,
        draftsCount,
        triggerRealtimeSync
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
