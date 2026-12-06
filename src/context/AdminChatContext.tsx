import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from './AppContext.tsx';
import { authFetch, getInMemoryAuthToken, setInMemoryAuthToken } from '../lib/api.ts';
import {
  isRunningInIframe,
  registerPushServiceWorker,
  subscribeBrowserToWebPush,
  syncPushPreferencesOnServer,
  sendServerTestPush,
  showOsNotificationViaSwOrFallback
} from '../lib/pushNotifications.ts';
import type {
  AdminAlertNotification,
  AdminChatAttachment,
  AdminChatMessage,
  AdminChatRoom,
  AdminChatRoomType,
  AdminChatStaffMember
} from '../types.ts';

export type ChatNotifyMode = 'all' | 'mentions' | 'muted';

interface TypingEntry {
  userId: string;
  userName: string;
  expiresAt: number;
}

interface AdminChatContextValue {
  rooms: AdminChatRoom[];
  staff: AdminChatStaffMember[];
  onlineUserIds: string[];
  activeRoomId: string | null;
  messagesByRoom: Record<string, AdminChatMessage[]>;
  hasMoreByRoom: Record<string, boolean>;
  loadingBootstrap: boolean;
  loadingMessagesRoomId: string | null;
  wsConnected: boolean;
  totalUnreadCount: number;
  typingByRoom: Record<string, { userId: string; userName: string }[]>;
  notificationPermission: NotificationPermission | 'unsupported';
  backgroundPushActive: boolean;
  backgroundPushError: string | null;
  isInIframe: boolean;
  notifyMode: ChatNotifyMode;
  notifyApplications: boolean;
  soundEnabled: boolean;
  recentAlerts: AdminAlertNotification[];
  setNotifyMode: (mode: ChatNotifyMode) => void;
  setNotifyApplications: (enabled: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  markAllAlertsRead: () => void;
  clearRecentAlerts: () => void;
  requestBrowserNotifications: () => Promise<NotificationPermission | 'unsupported'>;
  selectRoom: (roomId: string) => Promise<void>;
  loadOlderMessages: (roomId: string) => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  createRoom: (payload: {
    type: 'public' | 'private';
    name: string;
    topic?: string;
    memberIds?: string[];
  }) => Promise<AdminChatRoom>;
  startDm: (targetUserId: string) => Promise<AdminChatRoom>;
  updateRoom: (
    roomId: string,
    patch: { name?: string; topic?: string; memberIds?: string[] }
  ) => Promise<AdminChatRoom>;
  deleteRoom: (roomId: string) => Promise<void>;
  clearRoomMessages: (roomId: string) => Promise<void>;
  sendMessage: (
    roomId: string,
    payload: {
      text?: string;
      replyToId?: string;
      mentions?: string[];
      attachments?: AdminChatAttachment[];
    }
  ) => Promise<AdminChatMessage>;
  editMessage: (messageId: string, newText: string) => Promise<AdminChatMessage>;
  deleteMessage: (messageId: string) => Promise<AdminChatMessage>;
  toggleReaction: (messageId: string, emoji: string) => Promise<AdminChatMessage>;
  togglePinMessage: (messageId: string) => Promise<AdminChatMessage>;
  markRoomRead: (roomId: string) => Promise<void>;
  uploadAttachment: (file: File) => Promise<AdminChatAttachment>;
  sendTyping: (roomId: string, isTyping: boolean) => void;
  playNotificationSound: () => void;
  testNotificationAlert: () => Promise<void>;
}

const AdminChatContext = createContext<AdminChatContextValue | undefined>(undefined);

const NOTIFY_MODE_KEY = 'nexgen_admin_chat_notify_mode';
const NOTIFY_APPLICATIONS_KEY = 'nexgen_admin_notify_applications';
const SOUND_ENABLED_KEY = 'nexgen_admin_chat_sound_enabled';

export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.09);

    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.24);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore audio context restrictions
  }
}

function normalizeRoomForViewer(
  room: AdminChatRoom,
  staffList: AdminChatStaffMember[],
  currentUserId?: string
): AdminChatRoom {
  if (room.type !== 'dm' || !currentUserId) return room;
  const otherId = (room.memberIds || []).find(id => id !== currentUserId) || currentUserId;
  const otherUser = staffList.find(s => s.id === otherId);
  if (!otherUser) return room;
  return {
    ...room,
    name: otherUser.name,
    topic: `${String(otherUser.role || '').replace(/_/g, ' ')} · @${otherUser.username}`
  };
}

function sortRoomsByRecent(list: AdminChatRoom[]): AdminChatRoom[] {
  return [...list].sort((a, b) => {
    const ta = String(a.lastMessageAt || a.updatedAt || a.createdAt || '');
    const tb = String(b.lastMessageAt || b.updatedAt || b.createdAt || '');
    return tb.localeCompare(ta);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export const AdminChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, adminTab, setActivePage, setAdminTab, triggerRealtimeSync, addToast } = useApp();

  const [rooms, setRooms] = useState<AdminChatRoom[]>([]);
  const [staff, setStaff] = useState<AdminChatStaffMember[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, AdminChatMessage[]>>({});
  const [hasMoreByRoom, setHasMoreByRoom] = useState<Record<string, boolean>>({});
  const [loadingBootstrap, setLoadingBootstrap] = useState<boolean>(false);
  const [loadingMessagesRoomId, setLoadingMessagesRoomId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [typingState, setTypingState] = useState<Record<string, TypingEntry[]>>({});

  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [backgroundPushActive, setBackgroundPushActive] = useState<boolean>(false);
  const [backgroundPushError, setBackgroundPushError] = useState<string | null>(null);
  const [isInIframe] = useState<boolean>(() => isRunningInIframe());
  const [recentAlerts, setRecentAlerts] = useState<AdminAlertNotification[]>([]);

  const [notifyMode, setNotifyModeState] = useState<ChatNotifyMode>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem(NOTIFY_MODE_KEY);
    return saved === 'mentions' || saved === 'muted' ? saved : 'all';
  });

  const [notifyApplications, setNotifyApplicationsState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(NOTIFY_APPLICATIONS_KEY);
    return saved !== 'false';
  });

  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem(SOUND_ENABLED_KEY);
    return saved !== 'false';
  });

  const setNotifyMode = useCallback((mode: ChatNotifyMode) => {
    setNotifyModeState(mode);
    try {
      window.localStorage.setItem(NOTIFY_MODE_KEY, mode);
    } catch {}
    if (currentUserRef.current) {
      void syncPushPreferencesOnServer({ notifyMode: mode });
    }
  }, []);

  const setNotifyApplications = useCallback((enabled: boolean) => {
    setNotifyApplicationsState(enabled);
    try {
      window.localStorage.setItem(NOTIFY_APPLICATIONS_KEY, enabled ? 'true' : 'false');
    } catch {}
    if (currentUserRef.current) {
      void syncPushPreferencesOnServer({ notifyApplications: enabled });
    }
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    try {
      window.localStorage.setItem(SOUND_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {}
  }, []);

  const pushRecentAlert = useCallback((alert: AdminAlertNotification) => {
    setRecentAlerts(prev => {
      const deduped = prev.filter(a => a.id !== alert.id);
      return [alert, ...deduped].slice(0, 30);
    });
  }, []);

  const markAllAlertsRead = useCallback(() => {
    setRecentAlerts(prev => prev.map(a => (a.read ? a : { ...a, read: true })));
  }, []);

  const clearRecentAlerts = useCallback(() => {
    setRecentAlerts([]);
  }, []);

  // Refs to keep WebSocket event handlers always fresh without reconnecting
  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  const adminTabRef = useRef(adminTab);
  const currentUserRef = useRef(currentUser);
  const roomsRef = useRef(rooms);
  const staffRef = useRef(staff);
  const notifyModeRef = useRef(notifyMode);
  const notifyApplicationsRef = useRef(notifyApplications);
  const soundEnabledRef = useRef(soundEnabled);
  const backgroundPushActiveRef = useRef(backgroundPushActive);
  const wsRef = useRef<WebSocket | null>(null);

  const addToastRef = useRef(addToast);
  const setActivePageRef = useRef(setActivePage);
  const setAdminTabRef = useRef(setAdminTab);
  const triggerRealtimeSyncRef = useRef(triggerRealtimeSync);

  useEffect(() => { activeRoomIdRef.current = activeRoomId; }, [activeRoomId]);
  useEffect(() => { adminTabRef.current = adminTab; }, [adminTab]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);
  useEffect(() => { roomsRef.current = rooms; }, [rooms]);
  useEffect(() => { staffRef.current = staff; }, [staff]);
  useEffect(() => { notifyModeRef.current = notifyMode; }, [notifyMode]);
  useEffect(() => { notifyApplicationsRef.current = notifyApplications; }, [notifyApplications]);
  useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);
  useEffect(() => { backgroundPushActiveRef.current = backgroundPushActive; }, [backgroundPushActive]);
  useEffect(() => { addToastRef.current = addToast; }, [addToast]);
  useEffect(() => { setActivePageRef.current = setActivePage; }, [setActivePage]);
  useEffect(() => { setAdminTabRef.current = setAdminTab; }, [setAdminTab]);
  useEffect(() => { triggerRealtimeSyncRef.current = triggerRealtimeSync; }, [triggerRealtimeSync]);

  const requestBrowserNotifications = useCallback(async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      addToastRef.current('Browser notifications are not supported on this device.', 'info');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      if (result === 'granted') {
        playNotificationChime();
        const subResult = await subscribeBrowserToWebPush({
          notifyMode: notifyModeRef.current,
          notifyApplications: notifyApplicationsRef.current
        });
        setBackgroundPushActive(subResult.ok);
        setBackgroundPushError(subResult.ok ? null : subResult.reason || null);

        if (subResult.ok) {
          addToastRef.current('Background Web Push active! Notifications will arrive even when this tab is minimized or closed.', 'success');
        } else {
          addToastRef.current('Browser alerts allowed! (Background push unavailable in this preview frame—open in full browser tab for closed-tab push.)', 'success');
        }

        await showOsNotificationViaSwOrFallback({
          title: 'NexGen Alerts Active',
          body: 'You will now receive instant alerts for New Applications & Team Chat messages.',
          url: '/admin',
          adminTab: 'applications',
          kind: 'system',
          tag: 'nx_alerts_enabled',
          onClickNavigate: () => {
            setActivePageRef.current('admin');
            setAdminTabRef.current('applications');
          }
        });
      } else if (result === 'denied') {
        setBackgroundPushActive(false);
        addToastRef.current(
          isRunningInIframe()
            ? 'Notification prompt was blocked inside the preview frame. Click "Open Full Tab" to allow OS notifications.'
            : 'Notifications are blocked in browser site settings. Click the padlock icon next to the URL to allow.',
          'error'
        );
      }
      return result;
    } catch {
      return Notification.permission;
    }
  }, []);

  const testNotificationAlert = useCallback(async () => {
    if (soundEnabledRef.current) {
      playNotificationChime();
    }
    addToastRef.current('Live Test Alert: Sound chime & notification pipeline triggered!', 'info');

    if (typeof window === 'undefined' || !('Notification' in window)) return;

    if (Notification.permission === 'default') {
      await requestBrowserNotifications();
      return;
    }

    if (Notification.permission === 'denied') {
      addToastRef.current(
        isRunningInIframe()
          ? 'OS popups are blocked by preview iframe. Open in a full browser tab to enable OS push alerts.'
          : 'OS alerts are blocked in site settings. Click the URL padlock icon to allow.',
        'error'
      );
      return;
    }

    if (backgroundPushActiveRef.current) {
      const serverRes = await sendServerTestPush();
      if (serverRes.ok && (serverRes.sent || 0) > 0) {
        addToastRef.current(`Background Web Push delivered to ${serverRes.sent} active browser subscription(s)!`, 'success');
        return;
      }
    }

    await showOsNotificationViaSwOrFallback({
      title: 'NexGen Council · Live Test Alert',
      body: 'Real-time & background alerts are active for New Applications and Team Chat messages.',
      url: '/admin/team-chat',
      adminTab: 'team-chat',
      kind: 'team-chat',
      tag: `nx_test_${Date.now()}`,
      onClickNavigate: () => {
        setActivePageRef.current('admin');
        setAdminTabRef.current('team-chat');
      }
    });
  }, [requestBrowserNotifications]);

  const markRoomRead = useCallback(async (roomId: string) => {
    if (!roomId) return;
    setRooms(prev => prev.map(r => (r.id === roomId ? { ...r, unreadCount: 0 } : r)));
    try {
      await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}/read`, {
        method: 'POST'
      });
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchRoomMessages = useCallback(async (roomId: string, before?: string, silent = false) => {
    if (!roomId) return;
    if (!silent) setLoadingMessagesRoomId(roomId);
    try {
      const qs = new URLSearchParams({ limit: '60' });
      if (before) qs.set('before', before);
      const res = await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}/messages?${qs.toString()}`);
      if (!res.ok) throw new Error('Failed to load messages');
      const data = await res.json();
      const fetched: AdminChatMessage[] = Array.isArray(data.messages) ? data.messages : [];
      setMessagesByRoom(prev => {
        const existing = prev[roomId] || [];
        if (!before) {
          return { ...prev, [roomId]: fetched };
        }
        const mergedMap = new Map<string, AdminChatMessage>();
        for (const m of fetched) mergedMap.set(m.id, m);
        for (const m of existing) mergedMap.set(m.id, m);
        const merged = Array.from(mergedMap.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return { ...prev, [roomId]: merged };
      });
      setHasMoreByRoom(prev => ({ ...prev, [roomId]: Boolean(data.hasMore) }));
    } catch (err: any) {
      if (!silent) {
        addToast(err?.message || 'Unable to load room messages.', 'error');
      }
    } finally {
      if (!silent) {
        setLoadingMessagesRoomId(curr => (curr === roomId ? null : curr));
      }
    }
  }, [addToast]);

  const selectRoom = useCallback(async (roomId: string) => {
    setActiveRoomId(roomId);
    await fetchRoomMessages(roomId);
    await markRoomRead(roomId);
  }, [fetchRoomMessages, markRoomRead]);

  const loadOlderMessages = useCallback(async (roomId: string) => {
    const existing = messagesByRoom[roomId] || [];
    if (existing.length === 0) return;
    await fetchRoomMessages(roomId, existing[0].createdAt);
  }, [fetchRoomMessages, messagesByRoom]);

  const refreshBootstrap = useCallback(async (silent = false) => {
    if (!currentUserRef.current) return;
    if (!silent) setLoadingBootstrap(true);
    try {
      const res = await authFetch('/api/admin/chat/bootstrap');
      if (!res.ok) return;
      const data = await res.json();
      const staffList: AdminChatStaffMember[] = Array.isArray(data.staff) ? data.staff : [];
      const onlineIds: string[] = Array.isArray(data.onlineUserIds) ? data.onlineUserIds : [];
      const rawRooms: AdminChatRoom[] = Array.isArray(data.rooms) ? data.rooms : [];
      const normalized = sortRoomsByRecent(
        rawRooms.map(r => normalizeRoomForViewer(r, staffList, currentUserRef.current?.id))
      );

      setStaff(staffList);
      setOnlineUserIds(onlineIds);
      setRooms(normalized);

      const currentSelected = activeRoomIdRef.current;
      const hasSelected = currentSelected && normalized.some(r => r.id === currentSelected);
      if (!hasSelected && normalized.length > 0) {
        const defaultRoom = normalized.find(r => r.id === 'chat_room_general') || normalized[0];
        setActiveRoomId(defaultRoom.id);
        fetchRoomMessages(defaultRoom.id, undefined, silent);
      }
    } finally {
      if (!silent) setLoadingBootstrap(false);
    }
  }, [fetchRoomMessages]);

  const selectRoomRef = useRef(selectRoom);
  const markRoomReadRef = useRef(markRoomRead);
  const refreshBootstrapRef = useRef(refreshBootstrap);
  const fetchRoomMessagesRef = useRef(fetchRoomMessages);

  useEffect(() => { selectRoomRef.current = selectRoom; }, [selectRoom]);
  useEffect(() => { markRoomReadRef.current = markRoomRead; }, [markRoomRead]);
  useEffect(() => { refreshBootstrapRef.current = refreshBootstrap; }, [refreshBootstrap]);
  useEffect(() => { fetchRoomMessagesRef.current = fetchRoomMessages; }, [fetchRoomMessages]);

  // Mark active room as read automatically when user navigates into team-chat tab
  useEffect(() => {
    if (adminTab === 'team-chat' && activeRoomId) {
      const room = rooms.find(r => r.id === activeRoomId);
      if (!messagesByRoom[activeRoomId]) {
        fetchRoomMessages(activeRoomId);
      }
      if (room && Number(room.unreadCount || 0) > 0) {
        markRoomRead(activeRoomId);
      }
    }
  }, [adminTab, activeRoomId, rooms, messagesByRoom, fetchRoomMessages, markRoomRead]);

  // Clean up expired typing entries every second
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingState(prev => {
        let changed = false;
        const next: Record<string, TypingEntry[]> = {};
        for (const [roomId, entries] of Object.entries(prev)) {
          const valid = entries.filter(e => e.expiresAt > now);
          if (valid.length !== entries.length) changed = true;
          if (valid.length > 0) next[roomId] = valid;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Sync notification permission state on focus & keep background Web Push registered
  useEffect(() => {
    const syncPermAndPush = async () => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      setNotificationPermission(Notification.permission);
      if (currentUserRef.current && Notification.permission === 'granted') {
        const res = await subscribeBrowserToWebPush({
          notifyMode: notifyModeRef.current,
          notifyApplications: notifyApplicationsRef.current
        });
        setBackgroundPushActive(res.ok);
        setBackgroundPushError(res.ok ? null : res.reason || null);
      }
    };
    window.addEventListener('focus', syncPermAndPush);
    return () => window.removeEventListener('focus', syncPermAndPush);
  }, []);

  // Register Push Service Worker & auto-subscribe on login if permission is already granted
  useEffect(() => {
    if (!currentUser) {
      setBackgroundPushActive(false);
      setBackgroundPushError(null);
      setRecentAlerts([]);
      return;
    }

    let cancelled = false;
    (async () => {
      await registerPushServiceWorker();
      if (cancelled) return;
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const res = await subscribeBrowserToWebPush({
          notifyMode: notifyModeRef.current,
          notifyApplications: notifyApplicationsRef.current
        });
        if (!cancelled) {
          setBackgroundPushActive(res.ok);
          setBackgroundPushError(res.ok ? null : res.reason || null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Listen to Service Worker click routing & resubscription requests
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'NEXGEN_NOTIFICATION_CLICK') {
        if (!currentUserRef.current) return;
        setActivePageRef.current('admin');
        if (payload.adminTab) {
          setAdminTabRef.current(payload.adminTab as any);
        }
        if (payload.roomId) {
          void selectRoomRef.current(String(payload.roomId));
        }
        void triggerRealtimeSyncRef.current(false);
      } else if (payload.type === 'NEXGEN_PUSH_RESUBSCRIBE') {
        if (currentUserRef.current && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          void subscribeBrowserToWebPush({
            notifyMode: notifyModeRef.current,
            notifyApplications: notifyApplicationsRef.current
          }).then(res => {
            setBackgroundPushActive(res.ok);
            setBackgroundPushError(res.ok ? null : res.reason || null);
          });
        }
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Persistent Admin Chat & Application Alerts WebSocket lifecycle (stays active across all pages when logged in)
  useEffect(() => {
    if (!currentUser) {
      setRooms([]);
      setStaff([]);
      setOnlineUserIds([]);
      setMessagesByRoom({});
      setActiveRoomId(null);
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let fallbackPollTimer: number | null = null;
    let refreshingToken = false;

    refreshBootstrap();

    const triggerDesktopAndToastAlert = (
      room: AdminChatRoom | undefined,
      message: AdminChatMessage
    ) => {
      const me = currentUserRef.current;
      if (!me || message.senderId === me.id) return;

      const mode = notifyModeRef.current;
      if (mode === 'muted') return;

      const isMentioned = Array.isArray(message.mentions) && message.mentions.includes(me.id);
      const isDm = room?.type === 'dm';
      if (mode === 'mentions' && !isMentioned && !isDm) return;

      const isViewingThisRoom =
        adminTabRef.current === 'team-chat' &&
        activeRoomIdRef.current === message.roomId &&
        typeof document !== 'undefined' &&
        !document.hidden;

      if (isViewingThisRoom) return;

      if (soundEnabledRef.current) {
        playNotificationChime();
      }

      const roomLabel = isDm
        ? message.senderName
        : `#${room?.name || 'Team Chat'}`;
      const preview = message.text
        ? message.text.slice(0, 120)
        : message.attachments?.length
        ? `Sent ${message.attachments.length} attachment${message.attachments.length > 1 ? 's' : ''}`
        : 'New message';

      const title = isDm ? `Direct Message · ${message.senderName}` : `${message.senderName} in ${roomLabel}`;
      pushRecentAlert({
        id: `chat_${message.id}`,
        kind: 'team-chat',
        title,
        body: preview,
        adminTab: 'team-chat',
        roomId: message.roomId,
        createdAt: message.createdAt || new Date().toISOString(),
        read: false
      });

      if (adminTabRef.current !== 'team-chat' || activeRoomIdRef.current !== message.roomId) {
        addToastRef.current(`${message.senderName} (${roomLabel}): ${preview}`, 'info');
      }

      const shouldFireDesktop =
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        (document.hidden || adminTabRef.current !== 'team-chat' || activeRoomIdRef.current !== message.roomId);

      if (shouldFireDesktop) {
        void showOsNotificationViaSwOrFallback({
          title,
          body: preview,
          url: '/admin/team-chat',
          adminTab: 'team-chat',
          roomId: message.roomId,
          kind: 'team-chat',
          tag: `nx_chat_${message.roomId}`,
          onClickNavigate: () => {
            setActivePageRef.current('admin');
            setAdminTabRef.current('team-chat');
            void selectRoomRef.current(message.roomId);
          }
        });
      }
    };

    const ensureFreshToken = async (): Promise<string | null> => {
      const existing = getInMemoryAuthToken();
      if (existing) return existing;
      if (refreshingToken) return null;
      refreshingToken = true;
      try {
        const res = await fetch('/api/auth/session', {
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
          credentials: 'include'
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.authenticated && data?.token) {
            setInMemoryAuthToken(data.token);
            return String(data.token);
          }
        }
      } catch {
        // Ignore session fetch failure
      } finally {
        refreshingToken = false;
      }
      return null;
    };

    const scheduleReconnect = (delayMs: number) => {
      if (cancelled || !currentUserRef.current) return;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!cancelled && currentUserRef.current) {
          connectWs();
        }
      }, delayMs);
    };

    const connectWs = async (forceReset = false) => {
      if (cancelled || !currentUserRef.current) return;

      if (forceReset && wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        try {
          old.close();
        } catch {}
      }

      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const token = getInMemoryAuthToken() || (await ensureFreshToken());
      if (cancelled || !currentUserRef.current) return;
      if (!token) {
        scheduleReconnect(200);
        return;
      }

      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/admin-chat`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      let pingTimer: number | null = null;
      let pongWatchdog: number | null = null;
      let connectTimeout: number | null = null;

      const clearSocketTimers = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (pongWatchdog !== null) {
          window.clearTimeout(pongWatchdog);
          pongWatchdog = null;
        }
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
          connectTimeout = null;
        }
      };

      const sendPingWithWatchdog = () => {
        if (cancelled || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
          if (pongWatchdog !== null) window.clearTimeout(pongWatchdog);
          pongWatchdog = window.setTimeout(() => {
            if (!cancelled && wsRef.current === ws) {
              try {
                ws.close();
              } catch {}
            }
          }, 3000);
        } catch {
          try {
            ws.close();
          } catch {}
        }
      };

      // Abort stalled handshake quickly (3.5s) instead of waiting 30-60s on mobile proxies
      connectTimeout = window.setTimeout(() => {
        if (!cancelled && wsRef.current === ws && ws.readyState === WebSocket.CONNECTING) {
          wsRef.current = null;
          setWsConnected(false);
          try {
            ws.close();
          } catch {}
          scheduleReconnect(50);
        }
      }, 3500);

      ws.onopen = () => {
        if (cancelled || wsRef.current !== ws) {
          clearSocketTimers();
          try {
            ws.close();
          } catch {}
          return;
        }
        if (connectTimeout !== null) {
          window.clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        try {
          ws.send(JSON.stringify({ type: 'auth', token }));
        } catch {}
        const wasReconnect = reconnectAttempt > 0;
        reconnectAttempt = 0;
        setWsConnected(true);

        if (wasReconnect) {
          refreshBootstrapRef.current(true);
          if (adminTabRef.current === 'team-chat' && activeRoomIdRef.current) {
            fetchRoomMessagesRef.current(activeRoomIdRef.current, undefined, true);
          }
        }

        if (adminTabRef.current === 'team-chat' && activeRoomIdRef.current && !document.hidden) {
          markRoomReadRef.current(activeRoomIdRef.current);
        }

        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(sendPingWithWatchdog, 10000);
      };

      ws.onmessage = (event) => {
        if (cancelled || wsRef.current !== ws) return;
        if (pongWatchdog !== null) {
          window.clearTimeout(pongWatchdog);
          pongWatchdog = null;
        }
        try {
          const data = JSON.parse(event.data);
          if (!data || !data.type) return;

          if (data.type === 'pong') {
            return;
          }

          if (data.type === 'chat:connected' || data.type === 'chat:presence') {
            const ids: string[] = Array.isArray(data.onlineUserIds) ? data.onlineUserIds : [];
            setOnlineUserIds(ids);
            const idSet = new Set(ids);
            setStaff(prev => prev.map(s => ({ ...s, online: idSet.has(s.id) })));
            return;
          }

          if (data.type === 'chat:room_created' && data.room) {
            const incoming = normalizeRoomForViewer(
              data.room as AdminChatRoom,
              staffRef.current,
              currentUserRef.current?.id
            );
            setRooms(prev => {
              if (prev.some(r => r.id === incoming.id)) return prev;
              return sortRoomsByRecent([incoming, ...prev]);
            });
            return;
          }

          if (data.type === 'chat:room_updated' && data.room) {
            const updated = normalizeRoomForViewer(
              data.room as AdminChatRoom,
              staffRef.current,
              currentUserRef.current?.id
            );
            setRooms(prev => {
              const exists = prev.some(r => r.id === updated.id);
              const next = exists
                ? prev.map(r => (r.id === updated.id ? { ...updated, unreadCount: r.unreadCount ?? updated.unreadCount ?? 0 } : r))
                : [updated, ...prev];
              return sortRoomsByRecent(next);
            });
            return;
          }

          if (data.type === 'chat:room_deleted' && data.roomId) {
            const deletedId = String(data.roomId);
            const remaining = roomsRef.current.filter(r => r.id !== deletedId);
            if (activeRoomIdRef.current === deletedId) {
              const fallback = remaining.find(r => r.id === 'chat_room_general') || remaining[0] || null;
              setActiveRoomId(fallback ? fallback.id : null);
            }
            setRooms(prev => prev.filter(r => r.id !== deletedId));
            setMessagesByRoom(prev => {
              if (!prev[deletedId]) return prev;
              const copy = { ...prev };
              delete copy[deletedId];
              return copy;
            });
            setHasMoreByRoom(prev => {
              if (!prev[deletedId]) return prev;
              const copy = { ...prev };
              delete copy[deletedId];
              return copy;
            });
            return;
          }

          if (data.type === 'chat:room_cleared' && data.roomId) {
            const clearedId = String(data.roomId);
            setMessagesByRoom(prev => ({ ...prev, [clearedId]: [] }));
            setHasMoreByRoom(prev => ({ ...prev, [clearedId]: false }));
            setRooms(prev =>
              prev.map(r =>
                r.id === clearedId
                  ? {
                      ...r,
                      unreadCount: 0,
                      lastMessageAt: undefined,
                      lastMessagePreview: undefined,
                      lastMessageSenderName: undefined
                    }
                  : r
              )
            );
            return;
          }

          if (data.type === 'chat:room_read' && data.roomId) {
            const rid = String(data.roomId);
            const readerId = String(data.userId || '');
            const lastRead = String(data.lastReadAt || '');
            const meId = currentUserRef.current?.id;

            if (readerId === meId) {
              setRooms(prev => prev.map(r => (r.id === rid ? { ...r, unreadCount: 0 } : r)));
            }

            if (readerId && readerId !== meId && lastRead) {
              const readerUser = staffRef.current.find(s => s.id === readerId);
              const readerName = readerUser?.name || (typeof data.userName === 'string' && data.userName.trim()) || 'Admin';
              setMessagesByRoom(prev => {
                const existing = prev[rid];
                if (!existing || existing.length === 0) return prev;
                const updatedMessages = existing.map(m => {
                  if (m.senderId === readerId) return m;
                  if (m.createdAt <= lastRead) {
                    const currentSeen = m.seenBy || [];
                    if (!currentSeen.some(sb => sb.userId === readerId)) {
                      return {
                        ...m,
                        seenBy: [...currentSeen, { userId: readerId, name: readerName, readAt: lastRead }]
                      };
                    }
                  }
                  return m;
                });
                return { ...prev, [rid]: updatedMessages };
              });
            }
            return;
          }

          if (data.type === 'chat:typing' && data.roomId && data.userId) {
            const rid = String(data.roomId);
            const uid = String(data.userId);
            if (uid === currentUserRef.current?.id) return;
            const uname = String(data.userName || 'Staff');
            setTypingState(prev => {
              const currentList = (prev[rid] || []).filter(e => e.userId !== uid);
              if (data.isTyping) {
                return {
                  ...prev,
                  [rid]: [...currentList, { userId: uid, userName: uname, expiresAt: Date.now() + 3500 }]
                };
              }
              return { ...prev, [rid]: currentList };
            });
            return;
          }

          if (data.type === 'chat:message_created' && data.message) {
            const msg = data.message as AdminChatMessage;
            const rid = msg.roomId;
            const meId = currentUserRef.current?.id;
            const isActiveOpen =
              adminTabRef.current === 'team-chat' &&
              activeRoomIdRef.current === rid &&
              typeof document !== 'undefined' &&
              !document.hidden;

            // Append idempotently
            setMessagesByRoom(prev => {
              const existing = prev[rid];
              if (!existing) return prev;
              if (existing.some(m => m.id === msg.id)) return prev;
              return { ...prev, [rid]: [...existing, msg] };
            });

            // Clear sender typing indicator
            setTypingState(prev => {
              if (!prev[rid]) return prev;
              return { ...prev, [rid]: prev[rid].filter(e => e.userId !== msg.senderId) };
            });

            const rawRoom: AdminChatRoom | undefined = data.room
              ? normalizeRoomForViewer(data.room as AdminChatRoom, staffRef.current, meId)
              : roomsRef.current.find(r => r.id === rid);

            setRooms(prev => {
              const idx = prev.findIndex(r => r.id === rid);
              const existingUnread = idx >= 0 ? Number(prev[idx].unreadCount || 0) : 0;
              const nextUnread =
                msg.senderId === meId || isActiveOpen ? 0 : existingUnread + 1;

              const updatedRoom: AdminChatRoom | null = idx >= 0
                ? {
                    ...prev[idx],
                    ...(rawRoom || {}),
                    unreadCount: nextUnread,
                    lastMessageAt: msg.createdAt,
                    lastMessageSenderName: msg.senderName,
                    lastMessagePreview:
                      msg.text?.slice(0, 90) ||
                      (msg.attachments?.length ? `Sent ${msg.attachments.length} attachment${msg.attachments.length > 1 ? 's' : ''}` : 'New message')
                  }
                : rawRoom
                ? { ...rawRoom, unreadCount: nextUnread }
                : null;

              if (!updatedRoom) return prev;
              const next = idx >= 0 ? prev.map((r, i) => (i === idx ? updatedRoom : r)) : [updatedRoom, ...prev];
              return sortRoomsByRecent(next);
            });

            if (isActiveOpen && msg.senderId !== meId) {
              markRoomReadRef.current(rid);
            } else {
              triggerDesktopAndToastAlert(rawRoom, msg);
            }
            return;
          }

          if (data.type === 'chat:message_updated' && data.message) {
            const msg = data.message as AdminChatMessage;
            setMessagesByRoom(prev => {
              const existing = prev[msg.roomId];
              if (!existing) return prev;
              return {
                ...prev,
                [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m))
              };
            });
            return;
          }

          if (data.type === 'chat:message_deleted' && data.message) {
            const msg = data.message as AdminChatMessage;
            setMessagesByRoom(prev => {
              const existing = prev[msg.roomId];
              if (!existing) return prev;
              return {
                ...prev,
                [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m))
              };
            });
            return;
          }

          if (data.type === 'admin:new_application') {
            const appKind: AdminAlertNotification['kind'] =
              data.applicationKind === 'membership' || data.applicationKind === 'program'
                ? data.applicationKind
                : 'volunteer';
            const title = String(data.title || 'New Application Received');
            const body = String(data.body || 'A new application was submitted.');
            const targetTab = String(data.adminTab || 'applications');
            const appId = String(data.applicationId || Date.now());
            const referenceCode = data.referenceCode ? String(data.referenceCode) : undefined;
            const createdAt = String(data.createdAt || new Date().toISOString());

            // Refresh pending application badges immediately & notify open queue tables
            void triggerRealtimeSyncRef.current(false);
            try {
              window.dispatchEvent(new CustomEvent('ng:new-application', { detail: data }));
            } catch {}

            if (!notifyApplicationsRef.current) return;

            if (soundEnabledRef.current) {
              playNotificationChime();
            }

            pushRecentAlert({
              id: String(data.id || `app_${appKind}_${appId}`),
              kind: appKind,
              title,
              body,
              adminTab: targetTab,
              referenceCode,
              createdAt,
              read: false
            });

            addToastRef.current(`${title}: ${body}`, 'info');

            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              const targetUrl = targetTab === 'memberships' ? '/admin/memberships' : '/admin';
              void showOsNotificationViaSwOrFallback({
                title,
                body,
                url: targetUrl,
                adminTab: targetTab,
                kind: appKind,
                tag: `nx_app_${appKind}_${appId}`,
                onClickNavigate: () => {
                  setActivePageRef.current('admin');
                  setAdminTabRef.current(targetTab as any);
                }
              });
            }
            return;
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        clearSocketTimers();
        // CRITICAL: Ignore close events from stale sockets (e.g. StrictMode unmount or replaced connections)
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        setWsConnected(false);
        if (cancelled || !currentUserRef.current) return;

        reconnectAttempt += 1;
        const delay = reconnectAttempt <= 2 ? 50 : Math.min(1500, 250 * reconnectAttempt);
        scheduleReconnect(delay);
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        try {
          ws.close();
        } catch {}
      };

      // Attach probe helper to instance for immediate wake checks
      (ws as unknown as { __probeAlive?: () => void }).__probeAlive = sendPingWithWatchdog;
    };

    connectWs();

    // Silent fallback sync every 4s ONLY while WebSocket is disconnected so messages & read receipts never stall
    fallbackPollTimer = window.setInterval(() => {
      if (cancelled || !currentUserRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        refreshBootstrapRef.current(true);
        if (adminTabRef.current === 'team-chat' && activeRoomIdRef.current) {
          fetchRoomMessagesRef.current(activeRoomIdRef.current, undefined, true);
        }
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          connectWs();
        }
      }
    }, 4000);

    const handleWakeOrOnline = () => {
      if (cancelled || !currentUserRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        refreshBootstrapRef.current(true);
        if (adminTabRef.current === 'team-chat' && activeRoomIdRef.current) {
          fetchRoomMessagesRef.current(activeRoomIdRef.current, undefined, true);
          if (!document.hidden) {
            markRoomReadRef.current(activeRoomIdRef.current);
          }
        }
        connectWs();
      } else if (ws.readyState === WebSocket.OPEN) {
        // Verify socket isn't a dead mobile zombie socket and sync missed receipts/reads
        const probe = (ws as unknown as { __probeAlive?: () => void }).__probeAlive;
        if (probe) probe();
        if (adminTabRef.current === 'team-chat' && activeRoomIdRef.current && !document.hidden) {
          markRoomReadRef.current(activeRoomIdRef.current);
          fetchRoomMessagesRef.current(activeRoomIdRef.current, undefined, true);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleWakeOrOnline();
      }
    };

    window.addEventListener('online', handleWakeOrOnline);
    window.addEventListener('focus', handleWakeOrOnline);
    window.addEventListener('pageshow', handleWakeOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleWakeOrOnline);
      window.removeEventListener('focus', handleWakeOrOnline);
      window.removeEventListener('pageshow', handleWakeOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (fallbackPollTimer !== null) window.clearInterval(fallbackPollTimer);
      if (wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        try {
          old.close();
        } catch {}
      }
      setWsConnected(false);
    };
  }, [currentUser?.id]);

  const createRoom = useCallback(async (payload: {
    type: 'public' | 'private';
    name: string;
    topic?: string;
    memberIds?: string[];
  }): Promise<AdminChatRoom> => {
    const res = await authFetch('/api/admin/chat/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.room) throw new Error(data.error || 'Could not create chat room.');
    const normalized = normalizeRoomForViewer(data.room, staffRef.current, currentUserRef.current?.id);
    setRooms(prev => {
      if (prev.some(r => r.id === normalized.id)) return prev;
      return sortRoomsByRecent([normalized, ...prev]);
    });
    await selectRoom(normalized.id);
    return normalized;
  }, [selectRoom]);

  const startDm = useCallback(async (targetUserId: string): Promise<AdminChatRoom> => {
    const res = await authFetch('/api/admin/chat/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'dm' as AdminChatRoomType, targetUserId })
    });
    const data = await res.json();
    if (!res.ok || !data.room) throw new Error(data.error || 'Could not open direct message.');
    const normalized = normalizeRoomForViewer(data.room, staffRef.current, currentUserRef.current?.id);
    setRooms(prev => {
      if (prev.some(r => r.id === normalized.id)) return prev;
      return sortRoomsByRecent([normalized, ...prev]);
    });
    await selectRoom(normalized.id);
    return normalized;
  }, [selectRoom]);

  const updateRoom = useCallback(async (
    roomId: string,
    patch: { name?: string; topic?: string; memberIds?: string[] }
  ): Promise<AdminChatRoom> => {
    const res = await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    const data = await res.json();
    if (!res.ok || !data.room) throw new Error(data.error || 'Could not update chat room.');
    const normalized = normalizeRoomForViewer(data.room, staffRef.current, currentUserRef.current?.id);
    setRooms(prev => sortRoomsByRecent(prev.map(r => (r.id === normalized.id ? { ...normalized, unreadCount: r.unreadCount } : r))));
    return normalized;
  }, []);

  const deleteRoom = useCallback(async (roomId: string): Promise<void> => {
    const res = await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}`, {
      method: 'DELETE'
    });
    const raw = await res.text();
    let data: any = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {}
    if (!res.ok) throw new Error(data.error || 'Could not delete chat room.');

    const remaining = roomsRef.current.filter(r => r.id !== roomId);
    if (activeRoomIdRef.current === roomId) {
      const fallback = remaining.find(r => r.id === 'chat_room_general') || remaining[0] || null;
      setActiveRoomId(fallback ? fallback.id : null);
    }
    setRooms(prev => prev.filter(r => r.id !== roomId));
    setMessagesByRoom(prev => {
      if (!prev[roomId]) return prev;
      const copy = { ...prev };
      delete copy[roomId];
      return copy;
    });
    setHasMoreByRoom(prev => {
      if (!prev[roomId]) return prev;
      const copy = { ...prev };
      delete copy[roomId];
      return copy;
    });
    setTypingState(prev => {
      if (!prev[roomId]) return prev;
      const copy = { ...prev };
      delete copy[roomId];
      return copy;
    });
  }, []);

  const clearRoomMessages = useCallback(async (roomId: string): Promise<void> => {
    const res = await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}/clear`, {
      method: 'POST'
    });
    const raw = await res.text();
    let data: any = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {}
    if (!res.ok) throw new Error(data.error || 'Could not clear room messages.');

    setMessagesByRoom(prev => ({ ...prev, [roomId]: [] }));
    setHasMoreByRoom(prev => ({ ...prev, [roomId]: false }));
    setRooms(prev =>
      prev.map(r =>
        r.id === roomId
          ? {
              ...r,
              unreadCount: 0,
              lastMessageAt: undefined,
              lastMessagePreview: undefined,
              lastMessageSenderName: undefined
            }
          : r
      )
    );
  }, []);

  const sendMessage = useCallback(async (
    roomId: string,
    payload: {
      text?: string;
      replyToId?: string;
      mentions?: string[];
      attachments?: AdminChatAttachment[];
    }
  ): Promise<AdminChatMessage> => {
    const res = await authFetch(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.message) throw new Error(data.error || 'Failed to send message.');
    const msg = data.message as AdminChatMessage;
    setMessagesByRoom(prev => {
      const existing = prev[roomId] || [];
      if (existing.some(m => m.id === msg.id)) return prev;
      return { ...prev, [roomId]: [...existing, msg] };
    });
    if (data.room) {
      const updatedRoom = normalizeRoomForViewer(data.room, staffRef.current, currentUserRef.current?.id);
      setRooms(prev =>
        sortRoomsByRecent(
          prev.map(r => (r.id === updatedRoom.id ? { ...updatedRoom, unreadCount: 0 } : r))
        )
      );
    }
    return msg;
  }, []);

  const editMessage = useCallback(async (messageId: string, newText: string): Promise<AdminChatMessage> => {
    const res = await authFetch(`/api/admin/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: newText })
    });
    const data = await res.json();
    if (!res.ok || !data.message) throw new Error(data.error || 'Failed to edit message.');
    const msg = data.message as AdminChatMessage;
    setMessagesByRoom(prev => {
      const existing = prev[msg.roomId];
      if (!existing) return prev;
      return { ...prev, [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m)) };
    });
    return msg;
  }, []);

  const deleteMessage = useCallback(async (messageId: string): Promise<AdminChatMessage> => {
    const res = await authFetch(`/api/admin/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    if (!res.ok || !data.message) throw new Error(data.error || 'Failed to delete message.');
    const msg = data.message as AdminChatMessage;
    setMessagesByRoom(prev => {
      const existing = prev[msg.roomId];
      if (!existing) return prev;
      return { ...prev, [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m)) };
    });
    return msg;
  }, []);

  const toggleReaction = useCallback(async (messageId: string, emoji: string): Promise<AdminChatMessage> => {
    const res = await authFetch(`/api/admin/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji })
    });
    const data = await res.json();
    if (!res.ok || !data.message) throw new Error(data.error || 'Failed to update reaction.');
    const msg = data.message as AdminChatMessage;
    setMessagesByRoom(prev => {
      const existing = prev[msg.roomId];
      if (!existing) return prev;
      return { ...prev, [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m)) };
    });
    return msg;
  }, []);

  const togglePinMessage = useCallback(async (messageId: string): Promise<AdminChatMessage> => {
    const res = await authFetch(`/api/admin/chat/messages/${encodeURIComponent(messageId)}/pin`, {
      method: 'POST'
    });
    const data = await res.json();
    if (!res.ok || !data.message) throw new Error(data.error || 'Failed to pin message.');
    const msg = data.message as AdminChatMessage;
    setMessagesByRoom(prev => {
      const existing = prev[msg.roomId];
      if (!existing) return prev;
      return { ...prev, [msg.roomId]: existing.map(m => (m.id === msg.id ? msg : m)) };
    });
    return msg;
  }, []);

  const uploadAttachment = useCallback(async (file: File): Promise<AdminChatAttachment> => {
    if (file.size > 8 * 1024 * 1024) {
      throw new Error(`"${file.name}" exceeds the 8 MB upload limit.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    const res = await authFetch('/api/admin/chat/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, dataUrl })
    });
    const data = await res.json();
    if (!res.ok || !data.attachment) throw new Error(data.error || 'Failed to upload file.');
    return data.attachment as AdminChatAttachment;
  }, []);

  const sendTyping = useCallback((roomId: string, isTyping: boolean) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: 'chat:typing', roomId, isTyping }));
    } catch {}
  }, []);

  const totalUnreadCount = useMemo(
    () => rooms.reduce((sum, r) => sum + Number(r.unreadCount || 0), 0),
    [rooms]
  );

  const typingByRoom = useMemo(() => {
    const mapped: Record<string, { userId: string; userName: string }[]> = {};
    for (const [rid, entries] of Object.entries(typingState)) {
      mapped[rid] = entries.map(e => ({ userId: e.userId, userName: e.userName }));
    }
    return mapped;
  }, [typingState]);

  const value: AdminChatContextValue = {
    rooms,
    staff,
    onlineUserIds,
    activeRoomId,
    messagesByRoom,
    hasMoreByRoom,
    loadingBootstrap,
    loadingMessagesRoomId,
    wsConnected,
    totalUnreadCount,
    typingByRoom,
    notificationPermission,
    backgroundPushActive,
    backgroundPushError,
    isInIframe,
    notifyMode,
    notifyApplications,
    soundEnabled,
    recentAlerts,
    setNotifyMode,
    setNotifyApplications,
    setSoundEnabled,
    markAllAlertsRead,
    clearRecentAlerts,
    requestBrowserNotifications,
    selectRoom,
    loadOlderMessages,
    refreshBootstrap,
    createRoom,
    startDm,
    updateRoom,
    deleteRoom,
    clearRoomMessages,
    sendMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    togglePinMessage,
    markRoomRead,
    uploadAttachment,
    sendTyping,
    playNotificationSound: playNotificationChime,
    testNotificationAlert
  };

  return <AdminChatContext.Provider value={value}>{children}</AdminChatContext.Provider>;
};

export function useAdminChat(): AdminChatContextValue {
  const ctx = useContext(AdminChatContext);
  if (!ctx) {
    throw new Error('useAdminChat must be used within AdminChatProvider');
  }
  return ctx;
}
