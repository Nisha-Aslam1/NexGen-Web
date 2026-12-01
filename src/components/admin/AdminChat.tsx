import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, normalizeUserRole } from '../../context/AppContext.tsx';
import { useAdminChat, ChatNotifyMode } from '../../context/AdminChatContext.tsx';
import { authFetch } from '../../lib/api.ts';
import type { AdminChatAttachment, AdminChatMessage, AdminChatRoom, AdminChatStaffMember } from '../../types.ts';
import {
  Bell,
  Check,
  Download,
  Edit3,
  FileText,
  Hash,
  Info,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  Loader2,
  Maximize2,
  PanelLeft,
  CheckCheck
} from 'lucide-react';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDateDivider(iso: string): string {
  try {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AuthAttachmentImage: React.FC<{
  attachment: AdminChatAttachment;
  onOpenLightbox: (att: AdminChatAttachment, objectUrl: string) => void;
}> = ({ attachment, onOpenLightbox }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    authFetch(attachment.url)
      .then(async res => {
        if (!res.ok) throw new Error('Image load failed');
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachment.url]);

  if (failed) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
        <FileText className="w-4 h-4 text-slate-400" />
        <span className="truncate max-w-[200px]">{attachment.originalName}</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="w-48 h-32 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenLightbox(attachment, blobUrl)}
      className="group relative block rounded-lg overflow-hidden border border-slate-200 bg-slate-100 max-w-xs cursor-pointer text-left"
    >
      <img
        src={blobUrl}
        alt={attachment.originalName}
        className="max-h-56 w-auto object-cover block"
      />
      <span className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900/75 text-white p-1 rounded">
        <Maximize2 className="w-3.5 h-3.5" />
      </span>
    </button>
  );
};

async function downloadAuthenticatedAttachment(attachment: AdminChatAttachment) {
  const res = await authFetch(attachment.url);
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = attachment.originalName || attachment.filename || 'attachment';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
}

function renderTextWithMentions(
  text: string,
  staff: AdminChatStaffMember[],
  mentionIds: string[] = [],
  currentUserId?: string
): React.ReactNode {
  if (!text) return null;
  const mentionedPeople = staff.filter(
    s => mentionIds.includes(s.id) || text.toLowerCase().includes(`@${s.name.toLowerCase()}`) || text.toLowerCase().includes(`@${s.username.toLowerCase()}`)
  );
  if (mentionedPeople.length === 0) {
    return <span className="whitespace-pre-wrap break-words">{text}</span>;
  }

  const tokens = mentionedPeople
    .flatMap(p => [`@${p.name}`, `@${p.username}`])
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (tokens.length === 0) {
    return <span className="whitespace-pre-wrap break-words">{text}</span>;
  }

  const escaped = tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((part, idx) => {
        if (part.startsWith('@')) {
          const matchedStaff = mentionedPeople.find(
            p => `@${p.name}`.toLowerCase() === part.toLowerCase() || `@${p.username}`.toLowerCase() === part.toLowerCase()
          );
          if (matchedStaff) {
            const isMe = matchedStaff.id === currentUserId;
            return (
              <span
                key={idx}
                className={`inline-block px-1 py-0.2 rounded font-semibold ${
                  isMe ? 'bg-amber-100 text-amber-900' : 'bg-blue-50 text-blue-700'
                }`}
              >
                {part}
              </span>
            );
          }
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}

export const AdminChat: React.FC = () => {
  const { currentUser, addToast } = useApp();
  const {
    rooms,
    staff,
    onlineUserIds,
    activeRoomId,
    messagesByRoom,
    hasMoreByRoom,
    loadingBootstrap,
    loadingMessagesRoomId,
    wsConnected,
    typingByRoom,
    notificationPermission,
    notifyMode,
    soundEnabled,
    setNotifyMode,
    setSoundEnabled,
    requestBrowserNotifications,
    playNotificationSound,
    selectRoom,
    loadOlderMessages,
    createRoom,
    startDm,
    updateRoom,
    deleteRoom,
    sendMessage,
    editMessage,
    deleteMessage,
    uploadAttachment,
    sendTyping,
    testNotificationAlert
  } = useAdminChat();

  const [sidebarSearch, setSidebarSearch] = useState('');
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [replyTo, setReplyTo] = useState<AdminChatMessage | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<AdminChatAttachment[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [sending, setSending] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedMentionIds, setSelectedMentionIds] = useState<string[]>([]);
  const [mentionHighlightIdx, setMentionHighlightIdx] = useState(0);

  // Edit / Highlight message state
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);

  // Create Room Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomType, setNewRoomType] = useState<'public' | 'private'>('public');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomTopic, setNewRoomTopic] = useState('');
  const [newRoomMembers, setNewRoomMembers] = useState<string[]>([]);
  const [creatingRoom, setCreatingRoom] = useState(false);

  // Room Details Editing
  const [editRoomName, setEditRoomName] = useState('');
  const [editRoomTopic, setEditRoomTopic] = useState('');
  const [editRoomMembers, setEditRoomMembers] = useState<string[]>([]);
  const [savingRoomDetails, setSavingRoomDetails] = useState(false);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);

  // Lightbox Modal
  const [lightboxData, setLightboxData] = useState<{ attachment: AdminChatAttachment; url: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const messageNodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const typingStopTimerRef = useRef<number | null>(null);
  const lastRoomRef = useRef<string | null>(null);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);
  const activeRoom: AdminChatRoom | null = useMemo(
    () => rooms.find(r => r.id === activeRoomId) || null,
    [rooms, activeRoomId]
  );
  const activeMessages: AdminChatMessage[] = useMemo(
    () => (activeRoomId ? messagesByRoom[activeRoomId] || [] : []),
    [messagesByRoom, activeRoomId]
  );
  const activeTyping = useMemo(
    () => (activeRoomId ? typingByRoom[activeRoomId] || [] : []),
    [typingByRoom, activeRoomId]
  );

  // Sync room details drawer form when active room changes
  useEffect(() => {
    if (activeRoom) {
      setEditRoomName(activeRoom.name);
      setEditRoomTopic(activeRoom.topic || '');
      setEditRoomMembers(activeRoom.memberIds || []);
      setConfirmDeleteRoom(false);
    }
    setReplyTo(null);
    setEditingMessageId(null);
    setConfirmDeleteMsgId(null);
  }, [activeRoom?.id, activeRoom?.name, activeRoom?.topic, activeRoom?.memberIds]);

  // Auto-scroll to bottom on room change or new incoming message
  useEffect(() => {
    const roomChanged = lastRoomRef.current !== activeRoomId;
    lastRoomRef.current = activeRoomId;
    if (streamEndRef.current) {
      streamEndRef.current.scrollIntoView({ behavior: roomChanged ? 'auto' : 'smooth' });
    }
  }, [activeRoomId, activeMessages.length]);

  const filteredRooms = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      r =>
        r.name.toLowerCase().includes(q) ||
        (r.topic && r.topic.toLowerCase().includes(q)) ||
        (r.lastMessagePreview && r.lastMessagePreview.toLowerCase().includes(q))
    );
  }, [rooms, sidebarSearch]);

  const publicRooms = useMemo(() => filteredRooms.filter(r => r.type === 'public'), [filteredRooms]);
  const privateRooms = useMemo(() => filteredRooms.filter(r => r.type === 'private'), [filteredRooms]);
  const dmRooms = useMemo(() => filteredRooms.filter(r => r.type === 'dm'), [filteredRooms]);

  const filteredStaffForDm = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return staff
      .filter(s => s.id !== currentUser?.id)
      .filter(s => !q || s.name.toLowerCase().includes(q) || s.username.toLowerCase().includes(q) || s.role.toLowerCase().includes(q))
      .sort((a, b) => Number(onlineSet.has(b.id)) - Number(onlineSet.has(a.id)) || a.name.localeCompare(b.name));
  }, [staff, currentUser?.id, sidebarSearch, onlineSet]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return staff
      .filter(s => s.id !== currentUser?.id)
      .filter(s => {
        if (activeRoom?.type === 'private' || activeRoom?.type === 'dm') {
          if (!(activeRoom.memberIds || []).includes(s.id)) return false;
        }
        return !q || s.name.toLowerCase().includes(q) || s.username.toLowerCase().includes(q);
      })
      .slice(0, 6);
  }, [mentionQuery, staff, currentUser?.id, activeRoom]);

  const roomMembersList = useMemo(() => {
    if (!activeRoom) return [];
    const base = activeRoom.type === 'public'
      ? staff
      : staff.filter(s => (activeRoom.memberIds || []).includes(s.id));
    return [...base].sort((a, b) => Number(onlineSet.has(b.id)) - Number(onlineSet.has(a.id)) || a.name.localeCompare(b.name));
  }, [activeRoom, staff, onlineSet]);

  const roomSharedAttachments = useMemo(() => {
    const list: { msgId: string; senderName: string; createdAt: string; attachment: AdminChatAttachment }[] = [];
    for (const msg of activeMessages) {
      if (msg.deletedAt || !msg.attachments?.length) continue;
      for (const att of msg.attachments) {
        list.push({ msgId: msg.id, senderName: msg.senderName, createdAt: msg.createdAt, attachment: att });
      }
    }
    return list.reverse();
  }, [activeMessages]);

  const isSuperAdmin = normalizeUserRole(currentUser?.role) === 'SUPER_ADMIN';
  const canEditRoom = Boolean(
    activeRoom &&
      activeRoom.type !== 'dm' &&
      (activeRoom.type === 'public' || activeRoom.createdBy === currentUser?.id || isSuperAdmin)
  );
  const canDeleteRoom = Boolean(
    activeRoom &&
      activeRoom.id !== 'chat_room_general' &&
      (
        activeRoom.type === 'public'
          ? (activeRoom.createdBy === currentUser?.id || isSuperAdmin)
          : (activeRoom.memberIds || []).includes(currentUser?.id || '') || isSuperAdmin
      )
  );

  const handleFilesUpload = async (files: FileList | File[]) => {
    const arr = Array.from(files).slice(0, 6 - pendingAttachments.length);
    if (arr.length === 0) return;
    setUploadingCount(c => c + arr.length);
    for (const f of arr) {
      try {
        const uploaded = await uploadAttachment(f);
        setPendingAttachments(prev => [...prev, uploaded]);
      } catch (err: any) {
        addToast(err?.message || `Failed to upload ${f.name}`, 'error');
      } finally {
        setUploadingCount(c => Math.max(0, c - 1));
      }
    }
  };

  const handleComposerChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setDraftText(val);

    if (activeRoomId) {
      sendTyping(activeRoomId, val.trim().length > 0);
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = window.setTimeout(() => {
        if (activeRoomId) sendTyping(activeRoomId, false);
      }, 2200);
    }

    const cursor = e.target.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const match = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_.\s]{0,24})$/);
    if (match) {
      const q = match[1];
      const atIdx = beforeCursor.lastIndexOf('@');
      setMentionQuery(q);
      setMentionStartIndex(atIdx);
      setMentionHighlightIdx(0);
    } else {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const insertMention = (member: AdminChatStaffMember) => {
    if (mentionStartIndex < 0) return;
    const cursor = composerRef.current?.selectionStart ?? draftText.length;
    const before = draftText.slice(0, mentionStartIndex);
    const after = draftText.slice(cursor);
    const inserted = `@${member.name} `;
    const nextText = `${before}${inserted}${after}`;
    setDraftText(nextText);
    setSelectedMentionIds(prev => (prev.includes(member.id) ? prev : [...prev, member.id]));
    setMentionQuery(null);
    setMentionStartIndex(-1);

    requestAnimationFrame(() => {
      if (composerRef.current) {
        composerRef.current.focus();
        const pos = before.length + inserted.length;
        composerRef.current.setSelectionRange(pos, pos);
      }
    });
  };

  const handleSendMessage = async () => {
    if (!activeRoomId || sending || uploadingCount > 0) return;
    const trimmed = draftText.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    // Collect mentioned staff IDs both from autocomplete selections and typed @Name / @username
    const matchedMentionIds = new Set(selectedMentionIds);
    const lowerText = trimmed.toLowerCase();
    for (const s of staff) {
      if (lowerText.includes(`@${s.name.toLowerCase()}`) || lowerText.includes(`@${s.username.toLowerCase()}`)) {
        matchedMentionIds.add(s.id);
      }
    }

    setSending(true);
    try {
      await sendMessage(activeRoomId, {
        text: trimmed,
        replyToId: replyTo?.id,
        mentions: Array.from(matchedMentionIds),
        attachments: pendingAttachments
      });
      setDraftText('');
      setReplyTo(null);
      setPendingAttachments([]);
      setSelectedMentionIds([]);
      setMentionQuery(null);
      sendTyping(activeRoomId, false);
    } catch (err: any) {
      addToast(err?.message || 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionHighlightIdx(i => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionHighlightIdx(i => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionCandidates[mentionHighlightIdx] || mentionCandidates[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleSaveEditMessage = async (msgId: string) => {
    const clean = editingText.trim();
    if (!clean) return;
    try {
      await editMessage(msgId, clean);
      setEditingMessageId(null);
      setEditingText('');
    } catch (err: any) {
      addToast(err?.message || 'Failed to update message.', 'error');
    }
  };

  const handleCreateRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) {
      addToast('Please enter a room name.', 'error');
      return;
    }
    setCreatingRoom(true);
    try {
      await createRoom({
        type: newRoomType,
        name: newRoomName.trim(),
        topic: newRoomTopic.trim(),
        memberIds: newRoomType === 'private' ? newRoomMembers : undefined
      });
      setShowCreateModal(false);
      setNewRoomName('');
      setNewRoomTopic('');
      setNewRoomMembers([]);
      setNewRoomType('public');
      addToast('Chat room created.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not create room.', 'error');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSaveRoomDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    setSavingRoomDetails(true);
    try {
      await updateRoom(activeRoom.id, {
        name: editRoomName.trim(),
        topic: editRoomTopic.trim(),
        memberIds: activeRoom.type === 'private' ? editRoomMembers : undefined
      });
      addToast('Room updated.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not update room.', 'error');
    } finally {
      setSavingRoomDetails(false);
    }
  };

  const handleDeleteCurrentRoom = async () => {
    if (!activeRoom) return;
    try {
      await deleteRoom(activeRoom.id);
      setDetailsOpen(false);
      setConfirmDeleteRoom(false);
      addToast('Room deleted.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Could not delete room.', 'error');
    }
  };

  const scrollToMessage = (messageId: string) => {
    const el = messageNodeRefs.current[messageId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMessageId(messageId);
      setTimeout(() => setHighlightedMessageId(curr => (curr === messageId ? null : curr)), 1800);
    }
  };

  const renderRoomItem = (room: AdminChatRoom) => {
    const isSelected = room.id === activeRoomId;
    const unread = Number(room.unreadCount || 0);
    const peerId = room.type === 'dm' ? (room.memberIds || []).find(id => id !== currentUser?.id) : undefined;
    const isPeerOnline = peerId ? onlineSet.has(peerId) : false;

    return (
      <div key={room.id} className="group relative flex items-center">
        <button
          type="button"
          onClick={() => {
            selectRoom(room.id);
            setMobileListOpen(false);
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
            isSelected
              ? 'bg-slate-900 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <div className="relative shrink-0">
            {room.type === 'public' ? (
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isSelected ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-500'}`}>
                <Hash className="w-3.5 h-3.5" />
              </div>
            ) : room.type === 'private' ? (
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isSelected ? 'bg-slate-800 text-amber-300' : 'bg-slate-100 text-slate-500'}`}>
                <Lock className="w-3.5 h-3.5" />
              </div>
            ) : (
              <div className={`w-7 h-7 rounded-full overflow-hidden flex items-center justify-center text-[11px] font-bold ${isSelected ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {room.type === 'dm' ? (() => {
                  const peerId = (room.memberIds || []).find(id => id !== currentUser?.id);
                  const peer = staff.find(s => s.id === peerId);
                  return peer?.avatar ? (
                    <img src={peer.avatar} alt={room.name} className="w-full h-full object-cover" />
                  ) : (
                    getInitials(room.name)
                  );
                })() : getInitials(room.name)}
              </div>
            )}
            {room.type === 'dm' && isPeerOnline && (
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
            )}
          </div>

          <div className="min-w-0 flex-1 pr-6">
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-semibold truncate ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                {room.name}
              </span>
              {unread > 0 && (
                <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded bg-blue-600 text-white text-[10px] font-bold tabular-nums flex items-center justify-center">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </div>
            {room.lastMessagePreview && (
              <p className={`text-[11px] truncate mt-0.5 ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                {room.lastMessageSenderName ? `${room.lastMessageSenderName.split(' ')[0]}: ` : ''}
                {room.lastMessagePreview}
              </p>
            )}
          </div>
        </button>

        {room.id !== 'chat_room_general' && (
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              if (window.confirm(`Delete "${room.name}"?`)) {
                try {
                  await deleteRoom(room.id);
                  addToast('Room deleted successfully.', 'success');
                } catch (err: any) {
                  addToast(err?.message || 'Could not delete room.', 'error');
                }
              }
            }}
            title="Delete room or DM"
            aria-label="Delete room or DM"
            className="absolute right-2 opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600 rounded bg-white/90 hover:bg-white shadow-xs transition-opacity cursor-pointer z-10"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Admin Team Chat</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time internal rooms, private channels, and direct messages ·{' '}
            <span className="tabular-nums font-medium text-slate-700">{onlineUserIds.length} online</span>
            {' · '}
            <span className={wsConnected ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
              {wsConnected ? 'Live connection active' : 'Reconnecting...'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Desktop Alert Permission in Header */}
          {notificationPermission === 'default' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={requestBrowserNotifications}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                title="Click to allow desktop message notifications in your browser"
              >
                <Bell className="w-3.5 h-3.5 animate-pulse" />
                <span>Allow Desktop Alerts</span>
              </button>
              <button
                type="button"
                onClick={testNotificationAlert}
                title="Test notification alert sound and popup"
                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:bg-slate-50 transition-colors cursor-pointer text-xs flex items-center gap-1 font-medium"
              >
                <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden sm:inline">Test Alert</span>
              </button>
            </div>
          )}
          {notificationPermission === 'denied' && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg" title="Click the padlock icon next to the address bar to unblock">
                Desktop Blocked (Click 🔒)
              </span>
              <button
                type="button"
                onClick={testNotificationAlert}
                title="Test in-app notification sound and toast"
                className="px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:bg-slate-50 transition-colors cursor-pointer text-xs flex items-center gap-1 font-medium"
              >
                <Volume2 className="w-3.5 h-3.5 text-slate-600" />
                <span className="hidden sm:inline">Test Alert</span>
              </button>
            </div>
          )}
          {notificationPermission === 'granted' && (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg font-medium">
                <Bell className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden sm:inline">Desktop Alerts Active</span>
              </span>
              <button
                type="button"
                onClick={testNotificationAlert}
                title="Test audio chime & desktop alert"
                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:bg-slate-50 transition-colors cursor-pointer text-xs flex items-center gap-1 font-medium"
              >
                <Bell className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden sm:inline">Test Alert</span>
              </button>
            </div>
          )}

          {/* Alert Filter Mode */}
          <select
            aria-label="Notification preference"
            value={notifyMode}
            onChange={(e) => setNotifyMode(e.target.value as ChatNotifyMode)}
            className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
          >
            <option value="all">Notify: All Messages</option>
            <option value="mentions">Notify: @Mentions & DMs</option>
            <option value="muted">Notify: Muted</option>
          </select>

          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            title={soundEnabled ? 'Mute notification chime' : 'Enable notification chime'}
            aria-label={soundEnabled ? 'Mute notification chime' : 'Enable notification chime'}
            className="p-2 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-slate-700" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Room</span>
          </button>
        </div>
      </div>

      {/* Prominent Notification Permission Banner when permission is default */}
      {notificationPermission === 'default' && (
        <div className="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 via-indigo-50/50 to-amber-50 p-4 shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                <Bell className="w-5 h-5 animate-bounce" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Allow Browser Notifications for Live Desktop Alerts</span>
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                    Optional Desktop Popups
                  </span>
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Browser security mandates explicit permission before OS desktop alerts can pop up outside this tab. <strong>Even without desktop permission</strong>, in-app notification toasts, audio chimes, and live unread badges work automatically across all admin pages!
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 pl-13 md:pl-0">
              <button
                type="button"
                onClick={async () => {
                  await requestBrowserNotifications();
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-all hover:shadow cursor-pointer active:scale-95"
              >
                <Bell className="w-4 h-4" />
                <span>Allow Desktop Popups</span>
              </button>
              <button
                type="button"
                onClick={testNotificationAlert}
                title="Test audio chime and alert notification"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Test Alert</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Blocked Notification Guidance Banner */}
      {notificationPermission === 'denied' && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Info className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>Desktop notifications are blocked by your browser:</strong> Click the padlock or tune icon <span className="font-mono bg-white px-1.5 py-0.5 rounded border border-rose-300 text-slate-800">🔒</span> on the left of the website URL address bar, and set <strong>Notifications</strong> to <strong>Allow</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={testNotificationAlert}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-200 text-rose-900 text-xs font-semibold shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <Volume2 className="w-3.5 h-3.5 text-rose-600" />
            <span>Test In-App Alert</span>
          </button>
        </div>
      )}

      {/* Main Split Chat Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex h-[calc(100vh-14.5rem)] min-h-[540px] relative">
        {/* Left Rooms & Staff Sidebar */}
        <aside
          className={`${
            mobileListOpen ? 'fixed inset-y-0 left-0 z-40 flex shadow-xl' : 'hidden'
          } md:static md:flex md:shadow-none w-72 flex-col border-r border-slate-200 bg-white shrink-0`}
        >
          <div className="p-3 border-b border-slate-200 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search rooms or staff..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setMobileListOpen(false)}
              className="md:hidden p-1.5 text-slate-500 hover:text-slate-800"
              aria-label="Close room list"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-5">
            {loadingBootstrap && rooms.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Loading team rooms...</span>
              </div>
            ) : (
              <>
                {/* Public Channels */}
                <div>
                  <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Public Channels</span>
                    <span className="tabular-nums">{publicRooms.length}</span>
                  </div>
                  <div className="space-y-0.5">
                    {publicRooms.map(renderRoomItem)}
                    {publicRooms.length === 0 && (
                      <p className="px-2.5 py-1.5 text-[11px] text-slate-400">No matching channels</p>
                    )}
                  </div>
                </div>

                {/* Private Invite Rooms */}
                <div>
                  <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Private Rooms</span>
                    <span className="tabular-nums">{privateRooms.length}</span>
                  </div>
                  <div className="space-y-0.5">
                    {privateRooms.map(renderRoomItem)}
                    {privateRooms.length === 0 && (
                      <p className="px-2.5 py-1.5 text-[11px] text-slate-400">No private rooms yet</p>
                    )}
                  </div>
                </div>

                {/* Direct Messages */}
                <div>
                  <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Direct Messages</span>
                    <span className="tabular-nums">{dmRooms.length}</span>
                  </div>
                  <div className="space-y-0.5">
                    {dmRooms.map(renderRoomItem)}
                    {dmRooms.length === 0 && (
                      <p className="px-2.5 py-1.5 text-[11px] text-slate-400">Select a colleague below to message</p>
                    )}
                  </div>
                </div>

                {/* Staff Directory / Quick Start DM */}
                <div>
                  <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>Staff Directory</span>
                    <span className="tabular-nums">{filteredStaffForDm.length}</span>
                  </div>
                  <div className="space-y-0.5">
                    {filteredStaffForDm.map(member => {
                      const isOnline = onlineSet.has(member.id);
                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={async () => {
                            try {
                              await startDm(member.id);
                              setMobileListOpen(false);
                            } catch (err: any) {
                              addToast(err?.message || 'Unable to open DM.', 'error');
                            }
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <div className="relative shrink-0">
                            <div className="w-6 h-6 rounded-full overflow-hidden bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center">
                              {member.avatar ? (
                                <img src={member.avatar} alt={member.name} className="w-full h-full object-cover" />
                              ) : (
                                getInitials(member.name)
                              )}
                            </div>
                            {isOnline && (
                              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-slate-800 truncate">{member.name}</p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {member.role.replace(/_/g, ' ')}
                            </p>
                          </div>
                          <MessageSquare className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Center Message Area */}
        <section
          className="flex-1 flex flex-col min-w-0 relative bg-white"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files?.length) {
              handleFilesUpload(e.dataTransfer.files);
            }
          }}
        >
          {isDragOver && activeRoom && (
            <div className="absolute inset-0 z-30 bg-blue-50/90 border-2 border-dashed border-blue-500 rounded-lg m-2 flex flex-col items-center justify-center gap-2 pointer-events-none">
              <Paperclip className="w-8 h-8 text-blue-600" />
              <p className="text-sm font-semibold text-blue-900">Drop images or documents to attach</p>
            </div>
          )}

          {/* Room Header */}
          <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileListOpen(true)}
                className="md:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Open chat rooms"
              >
                <PanelLeft className="w-4 h-4" />
              </button>

              {activeRoom ? (
                <>
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    {activeRoom.type === 'public' ? (
                      <Hash className="w-4 h-4" />
                    ) : activeRoom.type === 'private' ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <span className="text-xs font-bold">{getInitials(activeRoom.name)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-900 truncate">{activeRoom.name}</h2>
                    <p className="text-[11px] text-slate-500 truncate">
                      {activeRoom.topic ||
                        (activeRoom.type === 'public'
                          ? 'Public staff channel'
                          : activeRoom.type === 'private'
                          ? 'Private invite-only room'
                          : 'Direct message')}
                    </p>
                  </div>
                </>
              ) : (
                <span className="text-sm font-semibold text-slate-500">Select a room to start chatting</span>
              )}
            </div>

            {activeRoom && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailsOpen(o => !o)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    detailsOpen
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{roomMembersList.length}</span>
                  <Info className="w-3.5 h-3.5 ml-0.5" />
                </button>
              </div>
            )}
          </div>

          {/* Message Stream */}
          {!activeRoom ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-400">
              <MessageSquare className="w-10 h-10 mb-3 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">No room selected</p>
              <p className="text-xs mt-1">Choose a channel on the left or create a new team room.</p>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3">
                {hasMoreByRoom[activeRoom.id] && (
                  <div className="text-center pb-2">
                    <button
                      type="button"
                      onClick={() => loadOlderMessages(activeRoom.id)}
                      disabled={loadingMessagesRoomId === activeRoom.id}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {loadingMessagesRoomId === activeRoom.id ? 'Loading...' : 'Load older messages'}
                    </button>
                  </div>
                )}

                {loadingMessagesRoomId === activeRoom.id && activeMessages.length === 0 ? (
                  <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Loading messages...</span>
                  </div>
                ) : activeMessages.length === 0 ? (
                  <div className="py-16 text-center">
                    <p className="text-sm font-semibold text-slate-800">Start the conversation in {activeRoom.name}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Send updates, @mention teammates, or share documents and screenshots securely.
                    </p>
                  </div>
                ) : (
                  activeMessages.map((msg, idx) => {
                    const prevMsg = idx > 0 ? activeMessages[idx - 1] : null;
                    const showDateDivider =
                      !prevMsg || formatDateDivider(prevMsg.createdAt) !== formatDateDivider(msg.createdAt);
                    const isMine = msg.senderId === currentUser?.id;
                    const canDelete = !msg.deletedAt && (isMine || isSuperAdmin);
                    const canEdit = !msg.deletedAt && isMine;
                    const isHighlighted = highlightedMessageId === msg.id;

                    return (
                      <React.Fragment key={msg.id}>
                        {showDateDivider && (
                          <div className="flex items-center gap-3 py-2">
                            <div className="h-px bg-slate-200 flex-1" />
                            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                              {formatDateDivider(msg.createdAt)}
                            </span>
                            <div className="h-px bg-slate-200 flex-1" />
                          </div>
                        )}

                        <div
                          ref={(el) => {
                            messageNodeRefs.current[msg.id] = el;
                          }}
                          className={`group flex items-start gap-3 px-2.5 py-2 rounded-lg transition-colors ${
                            isHighlighted ? 'bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {(() => {
                              const staffSender = staff.find(s => s.id === msg.senderId);
                              const av = msg.senderAvatar || staffSender?.avatar;
                              return av ? (
                                <img src={av} alt={msg.senderName} className="w-full h-full object-cover" />
                              ) : (
                                getInitials(msg.senderName)
                              );
                            })()}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline justify-between gap-2">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                                <span className="text-xs font-bold text-slate-900">{msg.senderName}</span>
                                <span className="text-[11px] text-slate-400">
                                  {String(msg.senderRole || '').replace(/_/g, ' ')}
                                </span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {formatMessageTime(msg.createdAt)}
                                </span>
                                {msg.editedAt && !msg.deletedAt && (
                                  <span className="text-[10px] text-slate-400">(edited)</span>
                                )}
                              </div>

                              {/* Hover Actions */}
                              {!msg.deletedAt && (
                                <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyTo(msg);
                                      composerRef.current?.focus();
                                    }}
                                    title="Reply"
                                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                                  >
                                    <Reply className="w-3.5 h-3.5" />
                                  </button>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMessageId(msg.id);
                                        setEditingText(msg.text);
                                      }}
                                      title="Edit message"
                                      className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {canDelete && (
                                    confirmDeleteMsgId === msg.id ? (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            await deleteMessage(msg.id);
                                            setConfirmDeleteMsgId(null);
                                          } catch (err: any) {
                                            addToast(err?.message || 'Delete failed', 'error');
                                          }
                                        }}
                                        className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteMsgId(msg.id)}
                                        title="Delete message"
                                        className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Quoted Reply Preview */}
                            {msg.replyToId && !msg.deletedAt && (
                              <button
                                type="button"
                                onClick={() => scrollToMessage(msg.replyToId!)}
                                className="mt-1 mb-1.5 w-full max-w-lg text-left rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 transition-colors cursor-pointer block"
                              >
                                <span className="text-[11px] font-semibold text-slate-700 block">
                                  Replying to {msg.replyToSenderName || 'staff member'}
                                </span>
                                <span className="text-[11px] text-slate-500 truncate block">
                                  {msg.replyToSnippet || 'View original message'}
                                </span>
                              </button>
                            )}

                            {/* Body or Inline Editor */}
                            {msg.deletedAt ? (
                              <p className="text-xs italic text-slate-400 mt-1">Message deleted</p>
                            ) : editingMessageId === msg.id ? (
                              <div className="mt-1.5 space-y-2 max-w-xl">
                                <textarea
                                  value={editingText}
                                  onChange={(e) => setEditingText(e.target.value)}
                                  rows={2}
                                  className="w-full text-xs border border-slate-300 rounded-lg p-2 focus:outline-none focus:border-blue-500"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEditMessage(msg.id)}
                                    className="px-2.5 py-1 rounded bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingMessageId(null)}
                                    className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                {msg.text && (
                                  <div className="text-[13px] leading-relaxed text-slate-800 mt-0.5">
                                    {renderTextWithMentions(msg.text, staff, msg.mentions, currentUser?.id)}
                                  </div>
                                )}

                                {msg.seenBy && msg.seenBy.length > 0 && (
                                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                                    <CheckCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                    <span className="truncate">
                                      Seen by {msg.seenBy.map(s => s.name.split(' ')[0]).join(', ')}
                                    </span>
                                  </div>
                                )}

                                {msg.attachments && msg.attachments.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {msg.attachments.map(att =>
                                      att.isImage ? (
                                        <AuthAttachmentImage
                                          key={att.id}
                                          attachment={att}
                                          onOpenLightbox={(a, url) => setLightboxData({ attachment: a, url })}
                                        />
                                      ) : (
                                        <button
                                          key={att.id}
                                          type="button"
                                          onClick={async () => {
                                            try {
                                              await downloadAuthenticatedAttachment(att);
                                            } catch {
                                              addToast('Failed to download file.', 'error');
                                            }
                                          }}
                                          className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-left transition-colors cursor-pointer max-w-xs"
                                        >
                                          <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                                          <div className="min-w-0 flex-1">
                                            <p className="text-xs font-medium text-slate-800 truncate">{att.originalName}</p>
                                            <p className="text-[10px] text-slate-400 tabular-nums">{formatBytes(att.sizeBytes)}</p>
                                          </div>
                                          <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                        </button>
                                      )
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={streamEndRef} />
              </div>

              {/* Typing Indicator */}
              {activeTyping.length > 0 && (
                <div className="px-5 py-1 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100">
                  {activeTyping.map(t => t.userName).join(', ')} {activeTyping.length === 1 ? 'is' : 'are'} typing...
                </div>
              )}

              {/* Composer */}
              <div className="p-3 sm:p-4 border-t border-slate-200 bg-white relative">
                {/* @mention Popover */}
                {mentionQuery !== null && mentionCandidates.length > 0 && (
                  <div className="absolute bottom-full left-4 mb-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-30">
                    <div className="px-3 py-1.5 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Mention teammate
                    </div>
                    {mentionCandidates.map((cand, i) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => insertMention(cand)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs cursor-pointer ${
                          i === mentionHighlightIdx ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-semibold block truncate">{cand.name}</span>
                          <span className="text-[10px] text-slate-400 truncate block">
                            @{cand.username} · {cand.role.replace(/_/g, ' ')}
                          </span>
                        </div>
                        {onlineSet.has(cand.id) && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {/* Reply Banner */}
                {replyTo && (
                  <div className="mb-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold text-slate-800 block">
                        Replying to {replyTo.senderName}
                      </span>
                      <span className="text-[11px] text-slate-500 truncate block">
                        {replyTo.text || '[Attachment]'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Cancel reply"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Pending Attachment Chips */}
                {(pendingAttachments.length > 0 || uploadingCount > 0) && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {pendingAttachments.map(att => (
                      <div
                        key={att.id}
                        className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate max-w-[160px]">{att.originalName}</span>
                        <span className="text-[10px] text-slate-400 tabular-nums">{formatBytes(att.sizeBytes)}</span>
                        <button
                          type="button"
                          onClick={() => setPendingAttachments(prev => prev.filter(p => p.id !== att.id))}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Remove attachment"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {uploadingCount > 0 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-700">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Uploading {uploadingCount} file...</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        handleFilesUpload(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={pendingAttachments.length >= 6}
                    title="Attach image or document (max 8 MB)"
                    aria-label="Attach file"
                    className="p-2.5 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={draftText}
                    onChange={handleComposerChange}
                    onKeyDown={handleComposerKeyDown}
                    onPaste={(e) => {
                      const items = e.clipboardData?.files;
                      if (items && items.length > 0) {
                        e.preventDefault();
                        handleFilesUpload(items);
                      }
                    }}
                    placeholder={`Message ${activeRoom.type === 'dm' ? activeRoom.name : `#${activeRoom.name}`}... Use @ to mention, Shift+Enter for new line`}
                    className="flex-1 resize-none text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500 max-h-36 leading-relaxed"
                  />

                  <button
                    type="button"
                    onClick={handleSendMessage}
                    disabled={sending || uploadingCount > 0 || (!draftText.trim() && pendingAttachments.length === 0)}
                    className="px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right Room Details Drawer */}
        {detailsOpen && activeRoom && (
          <aside className="w-72 border-l border-slate-200 bg-slate-50/70 flex flex-col shrink-0 overflow-y-auto">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Room Details</span>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-6">
              {/* Edit Room Settings */}
              {canEditRoom && (
                <form onSubmit={handleSaveRoomDetails} className="space-y-3 bg-white p-3 rounded-xl border border-slate-200">
                  <div className="text-xs font-bold text-slate-800">Channel Settings</div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Room Name</label>
                    <input
                      type="text"
                      value={editRoomName}
                      onChange={(e) => setEditRoomName(e.target.value)}
                      maxLength={60}
                      className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Topic</label>
                    <input
                      type="text"
                      value={editRoomTopic}
                      onChange={(e) => setEditRoomTopic(e.target.value)}
                      maxLength={180}
                      placeholder="Purpose or agenda..."
                      className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {activeRoom.type === 'private' && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Invited Members</label>
                      <div className="max-h-36 overflow-y-auto space-y-1 border border-slate-200 rounded-lg p-2 bg-slate-50">
                        {staff.map(s => {
                          const isCreator = s.id === activeRoom.createdBy;
                          const checked = isCreator || editRoomMembers.includes(s.id);
                          return (
                            <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer py-0.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isCreator}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditRoomMembers(prev => Array.from(new Set([...prev, s.id])));
                                  } else {
                                    setEditRoomMembers(prev => prev.filter(id => id !== s.id));
                                  }
                                }}
                                className="rounded border-slate-300"
                              />
                              <span className="truncate flex-1">{s.name}</span>
                              {isCreator && <span className="text-[10px] text-slate-400">Owner</span>}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingRoomDetails}
                    className="w-full py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingRoomDetails ? 'Saving...' : 'Save Room Changes'}
                  </button>
                </form>
              )}

              {/* Members Roster */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Members ({roomMembersList.length})
                </h3>
                <div className="space-y-1.5">
                  {roomMembersList.map(m => {
                    const online = onlineSet.has(m.id);
                    return (
                      <div key={m.id} className="flex items-center gap-2.5 bg-white px-2.5 py-2 rounded-lg border border-slate-200">
                        <div className="relative shrink-0">
                          <div className="w-7 h-7 rounded-full overflow-hidden bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center">
                            {m.avatar ? (
                              <img src={m.avatar} alt={m.name} className="w-full h-full object-cover" />
                            ) : (
                              getInitials(m.name)
                            )}
                          </div>
                          {online && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-900 truncate">{m.name}</p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {m.role.replace(/_/g, ' ')} · {online ? 'Online' : 'Offline'}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Shared Files */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Shared Files ({roomSharedAttachments.length})
                </h3>
                {roomSharedAttachments.length === 0 ? (
                  <p className="text-xs text-slate-400">No files shared in this room yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {roomSharedAttachments.slice(0, 12).map(item => (
                      <button
                        key={item.attachment.id}
                        type="button"
                        onClick={() => downloadAuthenticatedAttachment(item.attachment)}
                        className="w-full flex items-center gap-2 bg-white px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-left cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-800 truncate">{item.attachment.originalName}</p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {item.senderName} · {formatBytes(item.attachment.sizeBytes)}
                          </p>
                        </div>
                        <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Delete Room */}
              {canDeleteRoom && (
                <div className="pt-2 border-t border-slate-200">
                  {confirmDeleteRoom ? (
                    <div className="space-y-2 bg-rose-50 border border-rose-200 p-3 rounded-xl">
                      <p className="text-xs text-rose-900 font-medium">
                        Delete "{activeRoom.name}" and all its messages permanently?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleDeleteCurrentRoom}
                          className="flex-1 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Yes, Delete Room
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRoom(false)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-600 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRoom(true)}
                      className="w-full py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Room</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Create Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create Team Chat Room</h3>
                <p className="text-xs text-slate-500">Launch a public channel or private invite-only group.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoomSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewRoomType('public')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    newRoomType === 'public'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Hash className="w-4 h-4 mb-1" />
                  <span className="text-xs font-bold block">Public Channel</span>
                  <span className={`text-[10px] block mt-0.5 ${newRoomType === 'public' ? 'text-slate-300' : 'text-slate-400'}`}>
                    All admin & staff members
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewRoomType('private')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    newRoomType === 'private'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Lock className="w-4 h-4 mb-1" />
                  <span className="text-xs font-bold block">Private Room</span>
                  <span className={`text-[10px] block mt-0.5 ${newRoomType === 'private' ? 'text-slate-300' : 'text-slate-400'}`}>
                    Selected members only
                  </span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Room Name</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="e.g. Membership Desk or Summit Planning"
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Topic / Purpose (Optional)</label>
                <input
                  type="text"
                  maxLength={180}
                  value={newRoomTopic}
                  onChange={(e) => setNewRoomTopic(e.target.value)}
                  placeholder="Coordinate reviews, escalations, and approvals"
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500"
                />
              </div>

              {newRoomType === 'private' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-slate-500" />
                    <span>Invite Staff Members</span>
                  </label>
                  <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                    {staff
                      .filter(s => s.id !== currentUser?.id)
                      .map(s => {
                        const checked = newRoomMembers.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-white cursor-pointer text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewRoomMembers(prev => Array.from(new Set([...prev, s.id])));
                                  } else {
                                    setNewRoomMembers(prev => prev.filter(id => id !== s.id));
                                  }
                                }}
                                className="rounded border-slate-300"
                              />
                              <span className="font-medium text-slate-800 truncate">{s.name}</span>
                            </div>
                            <span className="text-[10px] text-slate-400 shrink-0">{s.role.replace(/_/g, ' ')}</span>
                          </label>
                        );
                      })}
                    {staff.filter(s => s.id !== currentUser?.id).length === 0 && (
                      <p className="text-xs text-slate-400 p-2">No other staff accounts available.</p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingRoom || !newRoomName.trim()}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {creatingRoom ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Create Room</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxData && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxData(null)}
        >
          <div
            className="max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between w-full text-white text-xs">
              <span className="truncate font-medium">{lightboxData.attachment.originalName}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadAuthenticatedAttachment(lightboxData.attachment)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxData(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={lightboxData.url}
              alt={lightboxData.attachment.originalName}
              className="max-h-[80vh] max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
