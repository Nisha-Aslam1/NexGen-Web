import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Sparkles,
  Send,
  Bot,
  User,
  Paperclip,
  Loader2,
  CheckCircle2,
  Calendar,
  Newspaper,
  Award,
  Activity,
  Image as ImageIcon,
  X,
  Check,
  Ban,
  History,
  Plus,
  Trash2,
  Clock,
  PanelLeftOpen,
  PanelLeftClose,
  Edit3
} from 'lucide-react';

interface ChatMsg {
  id?: string;
  role: 'user' | 'model';
  text: string;
  imageUrl?: string;
  executedActions?: any[];
  timestamp?: string;
}

interface PendingAction {
  id: string;
  type: string;
  operation?: 'create' | 'update' | 'publish' | 'delete';
  module?: string;
  targetId?: string;
  targetLabel?: string;
  args: Record<string, unknown>;
  expiresAt: string;
}

interface SessionSummary {
  id: string;
  title: string;
  messageCount: number;
  lastMessagePreview?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

const ACTION_LABELS: Record<string, string> = {
  create_event: 'Create Event',
  update_event: 'Edit Existing Event',
  create_news: 'Create News Article',
  update_news: 'Edit Existing News Article',
  create_program: 'Create Program',
  update_program: 'Edit Existing Program',
  create_team_member: 'Add Team Profile',
  update_team_member: 'Edit Team Profile',
  create_faq: 'Create FAQ Entry',
  update_faq: 'Edit Existing FAQ',
  create_gallery_item: 'Add Gallery Photo',
  update_gallery_item: 'Edit Gallery Photo',
  publish_draft: 'Publish Draft Live',
  update_settings: 'Update Website Settings',
  update_volunteer_application: 'Update Volunteer Application',
  update_volunteer: 'Edit Volunteer Profile',
  update_membership_application: 'Update Membership Application',
  update_member: 'Edit Council Member',
  update_inquiry: 'Update / Reply to Inquiry',
  update_donation: 'Update Donation Record',
  create_short_link: 'Create Short Link',
  update_short_link: 'Edit Short Link',
  manage_payment: 'Manage Payment / QR Config',
  manage_id_card: 'Manage Official ID Card',
  manage_appointment_letter: 'Manage Appointment Letter',
  manage_signatory: 'Manage Authorized Signatory',
  manage_registration: 'Manage Event / Program Registration',
  manage_event_certificate: 'Manage Event E-Certificate',
  manage_meeting: 'Manage Video Meeting',
  manage_support_conversation: 'Manage Live Support Chat',
  send_admin_email: 'Send Official Email',
  manage_team_chat: 'Admin Team Chat Action',
  manage_staff_user: 'Manage Admin Staff User',
  delete_record: 'Delete Record'
};

function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatExpiryRemaining(expiresAt?: string): string {
  if (!expiresAt) return '3d';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return 'Expiring';
  const totalHours = Math.ceil(ms / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days}d ${hours}h left`;
  return `${hours}h left`;
}

export const AdminAiAssistant: React.FC = () => {
  const { currentUser, addToast, setAdminTab, refreshData } = useApp();

  const buildWelcomeMessage = useCallback(
    (): ChatMsg => ({
      role: 'model',
      text: `Assalam-o-Alaikum, ${currentUser?.name || 'Admin'}! I am your **Full-Access NexGen Admin AI Assistant**. I can inspect and manage every Admin Panel section—including **Events, News, Programs, Draft Center, Applications, Payments & QR Config, ID Cards, Appointment Letters, Certificates, Video Meetings, Live Support Chats, Official Emails, Live Analytics, and CMS Settings**. All changes require your confirmation first, and chats are automatically saved for **3 days**.`
    }),
    [currentUser?.name]
  );

  const [messages, setMessages] = useState<ChatMsg[]>([buildWelcomeMessage()]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);

  const [inputText, setInputText] = useState('');
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [showRawActionArgs, setShowRawActionArgs] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [loading, setLoading] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasInitializedRef = useRef(false);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    });
  }, [messages, loading, pendingAction]);

  const loadSessionThread = useCallback(
    async (sessionId: string) => {
      setLoadingThread(true);
      try {
        const res = await authFetch(`/api/admin/ai/sessions/${encodeURIComponent(sessionId)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load chat session.');
        const loadedMsgs: ChatMsg[] = Array.isArray(data.session?.messages) ? data.session.messages : [];
        setActiveSessionId(sessionId);
        setPendingAction(null);
        setMessages(loadedMsgs.length > 0 ? loadedMsgs : [buildWelcomeMessage()]);
        setShowHistoryMobile(false);
      } catch (err: any) {
        addToast(err?.message || 'Failed to load chat session.', 'error');
      } finally {
        setLoadingThread(false);
      }
    },
    [addToast, buildWelcomeMessage]
  );

  const fetchSessionsList = useCallback(
    async (autoSelectLatest = false) => {
      setLoadingSessions(true);
      try {
        const res = await authFetch('/api/admin/ai/sessions');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load history');
        const list: SessionSummary[] = Array.isArray(data.sessions) ? data.sessions : [];
        setSessions(list);
        if (autoSelectLatest && list.length > 0) {
          await loadSessionThread(list[0].id);
        }
      } catch {
        // Silent fallback to fresh welcome chat
      } finally {
        setLoadingSessions(false);
      }
    },
    [loadSessionThread]
  );

  useEffect(() => {
    if (hasInitializedRef.current) return;
    hasInitializedRef.current = true;
    fetchSessionsList(true);
  }, [fetchSessionsList]);

  const handleNewChat = () => {
    setActiveSessionId(null);
    setPendingAction(null);
    setPendingImageUrl(null);
    setMessages([buildWelcomeMessage()]);
    setShowHistoryMobile(false);
  };

  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await authFetch(`/api/admin/ai/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Delete failed');
      setSessions(prev => prev.filter(s => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        handleNewChat();
      }
      addToast('Chat deleted from history.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not delete chat.', 'error');
    }
  };

  const handleClearAllSessions = async () => {
    if (sessions.length === 0) return;
    try {
      const res = await authFetch('/api/admin/ai/sessions', { method: 'DELETE' });
      if (!res.ok) throw new Error('Clear failed');
      setSessions([]);
      handleNewChat();
      addToast('All 3-day AI chat history cleared.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not clear AI chat history.', 'error');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      addToast('Please select a supported image up to 5 MB.', 'error');
      e.target.value = '';
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read this image.'));
        reader.readAsDataURL(file);
      });
      const res = await authFetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, filename: file.name, entityType: 'event', entityTitle: file.name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setPendingImageUrl(data.url);
      addToast('Image uploaded and attached.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const upsertSessionSummary = (summary?: SessionSummary) => {
    if (!summary?.id) return;
    setSessions(prev => [summary, ...prev.filter(s => s.id !== summary.id)]);
  };

  const handleSend = async (textToSend?: string) => {
    const promptText = (textToSend !== undefined ? textToSend : inputText).trim();
    if ((!promptText && !pendingImageUrl) || loading || pendingAction) return;
    const userMsg: ChatMsg = {
      role: 'user',
      text: promptText || (pendingImageUrl ? 'Attached image' : ''),
      imageUrl: pendingImageUrl || undefined,
      timestamp: new Date().toISOString()
    };
    const history = messages.slice(-12).map(m => ({ role: m.role, text: m.text, imageUrl: m.imageUrl }));
    setMessages(prev => [...prev, userMsg]);
    if (textToSend === undefined) setInputText('');
    const currentImage = pendingImageUrl;
    setPendingImageUrl(null);
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeSessionId || undefined,
          message: promptText,
          imageUrl: currentImage,
          history
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Admin AI request failed');
      if (data.sessionId) setActiveSessionId(data.sessionId);
      if (data.session) upsertSessionSummary(data.session);
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          text: data.reply || 'I have prepared a response.',
          timestamp: new Date().toISOString()
        }
      ]);
      setPendingAction(data.pendingAction || null);
      setShowRawActionArgs(false);
    } catch (err: any) {
      addToast(err?.message || 'Admin AI request failed.', 'error');
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          text: err?.message || 'I could not complete that request. Please try again.',
          timestamp: new Date().toISOString()
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!pendingAction || loading) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/ai/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmationId: pendingAction.id,
          sessionId: activeSessionId || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action could not be confirmed');
      const executed = data.executedAction;
      const summaryText = executed?.isDraft
        ? `Saved as a draft in Draft Center: ${executed?.title || executed?.type || 'Admin draft'}.`
        : `Confirmed and completed (${executed?.operation || 'update'}): ${executed?.title || executed?.type || 'Admin action'}.`;
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          text: summaryText,
          executedActions: executed ? [executed] : [],
          timestamp: new Date().toISOString()
        }
      ]);
      setPendingAction(null);
      await refreshData();
      fetchSessionsList(false);
      addToast(
        executed?.isDraft ? 'Draft saved to Draft Center.' : 'Admin AI action applied successfully.',
        'success'
      );
    } catch (err: any) {
      addToast(err?.message || 'Confirmation failed.', 'error');
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          text: err?.message || 'Confirmation failed. Please prepare the action again.',
          timestamp: new Date().toISOString()
        }
      ]);
      setPendingAction(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setPendingAction(null);
    setMessages(prev => [
      ...prev,
      { role: 'model', text: 'Action cancelled. No website changes were made.', timestamp: new Date().toISOString() }
    ]);
  };

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';

  const suggestions = [
    {
      label: 'Full dashboard & Draft Center summary',
      prompt: 'Give me a complete live overview across applications, payments, support chats, meetings, credentials, and Draft Center counts.'
    },
    {
      label: 'Live analytics & traffic insights',
      prompt: 'Show live website analytics for the last 7 days including top pages, visitors, and device breakdown.'
    },
    {
      label: 'Pending payments & credentials',
      prompt: 'List pending payments, payment alerts, recent ID cards, appointment letters, and certificates.'
    },
    {
      label: 'Support chats, inquiries & meetings',
      prompt: 'List open live support chats, pending inquiries, and upcoming video meetings so we can review or respond.'
    },
    {
      label: 'List & edit CMS / settings',
      prompt: 'List our existing events, programs, news articles, and current website settings so I can review or edit anything.'
    },
    ...(isSuperAdmin
      ? [
          {
            label: 'Staff access & database health',
            prompt: 'Show staff user accounts (roles & statuses) and database storage overview.'
          }
        ]
      : [])
  ];

  const actionLabel = (type: string) => ACTION_LABELS[type] || type;

  const operationBadgeStyle = (op?: string) => {
    if (op === 'delete') return 'bg-rose-100 text-rose-800 border-rose-300';
    if (op === 'update') return 'bg-blue-100 text-blue-800 border-blue-300';
    if (op === 'publish') return 'bg-amber-100 text-amber-900 border-amber-300';
    return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  };

  const historyPanel = (
    <div className="flex flex-col h-full min-h-0 bg-slate-50 border-r border-slate-200">
      <div className="p-3.5 border-b border-slate-200 bg-white space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
            <History className="w-4 h-4 text-indigo-600" />
            <span>3-Day History</span>
          </div>
          <button
            type="button"
            onClick={handleNewChat}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Chat
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3 text-indigo-500" />
            Auto-deletes after 3 days
          </span>
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllSessions}
              className="text-rose-600 hover:text-rose-700 font-semibold cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1.5">
        {loadingSessions ? (
          <div className="p-4 text-center text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1.5" />
            Loading history...
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400 leading-relaxed">
            No saved chats in the last 3 days. Start a conversation and it will automatically be saved here.
          </div>
        ) : (
          sessions.map(sess => {
            const isActive = sess.id === activeSessionId;
            return (
              <div
                key={sess.id}
                onClick={() => loadSessionThread(sess.id)}
                className={`group rounded-xl p-2.5 cursor-pointer border transition-all ${
                  isActive
                    ? 'bg-indigo-50 border-indigo-300 shadow-xs'
                    : 'bg-white hover:bg-slate-100 border-slate-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <p className={`text-xs font-semibold line-clamp-1 ${isActive ? 'text-indigo-950' : 'text-slate-800'}`}>
                    {sess.title}
                  </p>
                  <button
                    type="button"
                    onClick={e => handleDeleteSession(sess.id, e)}
                    title="Delete chat"
                    className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-600 transition-opacity shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {sess.lastMessagePreview && (
                  <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{sess.lastMessagePreview}</p>
                )}
                <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-slate-400">
                  <span>{formatRelativeTime(sess.updatedAt)} · {sess.messageCount} msgs</span>
                  <span className="text-indigo-600 font-medium">{formatExpiryRemaining(sess.expiresAt)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 max-w-6xl mx-auto w-full gap-3 overflow-hidden">
      <div className="shrink-0 bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-950 text-white rounded-2xl p-3.5 sm:p-4 shadow-xl border border-indigo-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-serif font-bold tracking-tight leading-tight">Admin AI Assistant</h1>
            <p className="text-[11px] sm:text-xs text-indigo-200 mt-0.5 line-clamp-1">
              Full Admin Panel access across Analytics, Payments, Credentials, Meetings, Support, Emails, Drafts & CMS Settings with 3-day chat history.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowHistoryMobile(v => !v)}
            className="lg:hidden px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            {showHistoryMobile ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
            History ({sessions.length})
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('drafts')}
            className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Award className="w-3.5 h-3.5" />
            Draft Center
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('events')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            Events
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('news')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Newspaper className="w-3.5 h-3.5" />
            News
          </button>
        </div>
      </div>

      <div className="shrink-0 flex items-center gap-2 overflow-x-auto pb-0.5">
        {suggestions.map(chip => (
          <button
            key={chip.label}
            type="button"
            disabled={loading || Boolean(pendingAction)}
            onClick={() => handleSend(chip.prompt)}
            className="whitespace-nowrap shrink-0 text-xs font-medium bg-white hover:bg-indigo-50 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl shadow-xs disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3 h-3 text-indigo-600 inline mr-1.5" />
            {chip.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 bg-white rounded-2xl border border-slate-200 shadow-sm flex overflow-hidden relative">
        {/* Desktop 3-Day History Sidebar */}
        <div className="hidden lg:flex lg:flex-col w-72 shrink-0 h-full min-h-0">{historyPanel}</div>

        {/* Mobile/Tablet 3-Day History Drawer */}
        {showHistoryMobile && (
          <div className="lg:hidden absolute inset-0 z-20 flex">
            <div className="w-72 max-w-[85%] h-full min-h-0 shadow-2xl">{historyPanel}</div>
            <div
              className="flex-1 bg-slate-900/40"
              onClick={() => setShowHistoryMobile(false)}
            />
          </div>
        )}

        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
          <div className="shrink-0 px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 truncate">
              <Edit3 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="font-semibold text-slate-800 truncate">
                {activeSessionId
                  ? sessions.find(s => s.id === activeSessionId)?.title || 'Saved Session'
                  : 'New Admin AI Session'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleNewChat}
              className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              New Chat
            </button>
          </div>

          <div ref={chatScrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
            {loadingThread ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin mr-2 text-indigo-600" />
                Loading saved conversation...
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div
                  key={msg.id || idx}
                  className={`flex items-start gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-white'
                        : 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white'
                    }`}
                  >
                    {msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                  </div>
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2 ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-white rounded-tr-none'
                        : 'bg-slate-100 text-slate-900 rounded-tl-none border border-slate-200/80'
                    }`}
                  >
                    {msg.imageUrl && (
                      <img
                        src={msg.imageUrl}
                        alt="Admin attachment"
                        className="max-h-48 rounded-xl object-cover border border-slate-300"
                      />
                    )}
                    {msg.role === 'user' ? (
                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    ) : (
                      <div className="min-w-0 break-words space-y-2 [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mt-3 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:mt-2 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_strong]:font-bold [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-300 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600 [&_a]:text-blue-700 [&_a]:underline [&_table]:w-full [&_table]:text-xs [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-slate-900 [&_pre]:p-3 [&_pre]:text-slate-100 [&_code]:rounded [&_code]:bg-slate-200 [&_code]:px-1">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                      </div>
                    )}
                    {msg.executedActions?.length ? (
                      <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {msg.executedActions.some(a => a?.isDraft)
                            ? 'Saved to Draft Center and logged.'
                            : 'Action completed and logged.'}
                        </span>
                        {msg.executedActions.some(a => a?.isDraft) && (
                          <button
                            type="button"
                            onClick={() => setAdminTab('drafts')}
                            className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold border border-amber-300 transition-colors cursor-pointer"
                          >
                            Open Draft Center →
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                Admin AI is inspecting records and preparing your request...
              </div>
            )}

            {pendingAction && (
              <div
                className={`ml-0 sm:ml-12 rounded-2xl border-2 p-4 space-y-3 ${
                  pendingAction.operation === 'delete'
                    ? 'border-rose-300 bg-rose-50'
                    : pendingAction.operation === 'update'
                    ? 'border-blue-300 bg-blue-50'
                    : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-slate-950 font-bold text-sm">
                    <Activity className="w-4 h-4" />
                    <span>Review action before applying</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold uppercase ${operationBadgeStyle(
                      pendingAction.operation
                    )}`}
                  >
                    {pendingAction.operation || 'action'}
                  </span>
                </div>

                <div>
                  <p className="text-sm font-bold text-slate-900">{actionLabel(pendingAction.type)}</p>
                  {(pendingAction.targetLabel || pendingAction.targetId) && (
                    <p className="text-xs text-slate-600 mt-0.5">
                      Target: <span className="font-semibold text-slate-900">{pendingAction.targetLabel}</span>
                      {pendingAction.targetId ? ` (${pendingAction.targetId})` : ''}
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-auto">
                  {Object.entries(pendingAction.args || {}).map(([key, val]) => (
                    <div key={key} className="px-3 py-2 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3 text-xs">
                      <span className="font-semibold text-slate-600 sm:w-36 shrink-0 break-all">{key}</span>
                      <span className="text-slate-900 break-words whitespace-pre-wrap flex-1">
                        {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-600">
                    Expires in 5 minutes. No changes have been written yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRawActionArgs(v => !v)}
                    className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                  >
                    {showRawActionArgs ? 'Hide raw JSON' : 'Show raw JSON'}
                  </button>
                </div>

                {showRawActionArgs && (
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px]">
                    {JSON.stringify(pendingAction.args, null, 2)}
                  </pre>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleConfirm}
                    className={`px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                      pendingAction.operation === 'delete'
                        ? 'bg-rose-700 hover:bg-rose-800'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 inline mr-1" />
                    {pendingAction.operation === 'delete' ? 'Confirm Delete' : 'Confirm and apply'}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleCancel}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5 inline mr-1" />
                    Cancel
                  </button>
                </div>
              </div>
            )}

          </div>

          {pendingImageUrl && (
            <div className="shrink-0 px-4 py-2 bg-indigo-50 border-t border-indigo-100 flex items-center justify-between gap-3">
              <span className="text-xs text-indigo-950 truncate">
                <ImageIcon className="w-4 h-4 inline mr-2" />
                Image attached: {pendingImageUrl}
              </span>
              <button
                type="button"
                onClick={() => setPendingImageUrl(null)}
                aria-label="Remove image"
                className="p-1 text-indigo-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="shrink-0 p-3 sm:p-4 border-t border-slate-200 bg-white">
            <div className="flex items-center gap-2">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingImage || loading || Boolean(pendingAction)}
                title="Upload image"
                className="p-2.5 rounded-xl border border-slate-300 text-slate-700 disabled:opacity-50 cursor-pointer"
              >
                {uploadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
              </button>
              <input
                type="text"
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Ask AI to inspect or manage analytics, payments, ID cards, letters, certificates, meetings, support, emails, CMS, or settings..."
                disabled={loading || Boolean(pendingAction)}
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-900 disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={loading || Boolean(pendingAction) || (!inputText.trim() && !pendingImageUrl)}
                className="px-5 py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs sm:text-sm font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
