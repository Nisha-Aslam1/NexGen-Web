import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import type {
  DraftContentType,
  DraftRecord,
  DraftSummaryStats,
  EventItem,
  FaqItem,
  NewsItem,
  Program,
  ProgramApplicationStatus,
  TeamMember
} from '../../types.ts';
import { ImageUploader } from '../common/ImageUploader.tsx';
import { RichTextEditor } from '../shared/RichTextEditor.tsx';
import { FormattedText } from '../shared/FormattedText.tsx';
import { EventFormDesignerModal } from './EventFormDesignerModal.tsx';
import { ProgramFormDesignerModal } from './ProgramFormDesignerModal.tsx';
import {
  Archive,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Edit2,
  Eye,
  FileText,
  Filter,
  Globe,
  HelpCircle,
  Layers,
  Loader2,
  MapPin,
  Newspaper,
  RefreshCw,
  Search,
  Send,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  Users,
  Video,
  X,
  AlertTriangle
} from 'lucide-react';

type DraftTabKey =
  | 'all'
  | 'event'
  | 'news'
  | 'program'
  | 'other'
  | 'recently_updated'
  | 'archived';

interface DraftListResponse {
  stats: DraftSummaryStats;
  categories: string[];
  items: DraftRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  allowedTypes: DraftContentType[];
}

const EMPTY_STATS: DraftSummaryStats = {
  totalDrafts: 0,
  draftEvents: 0,
  draftNews: 0,
  draftPrograms: 0,
  otherDrafts: 0,
  draftTeam: 0,
  draftFaqs: 0,
  archivedPrograms: 0,
  recentlyUpdated: 0,
  createdToday: 0
};

const TYPE_BADGE_STYLES: Record<DraftContentType, string> = {
  event: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  news: 'bg-sky-50 text-sky-800 border-sky-200',
  program: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  team: 'bg-violet-50 text-violet-800 border-violet-200',
  faq: 'bg-amber-50 text-amber-800 border-amber-200'
};

const STATUS_BADGE_STYLES: Record<DraftRecord['statusLabel'], string> = {
  Draft: 'bg-amber-100 text-amber-900 border-amber-300',
  Archived: 'bg-slate-200 text-slate-700 border-slate-300',
  Inactive: 'bg-violet-100 text-violet-900 border-violet-300',
  Hidden: 'bg-zinc-200 text-zinc-800 border-zinc-300'
};

function formatDateTime(iso?: string): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return 'Not recorded';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getTypeIcon(type: DraftContentType) {
  switch (type) {
    case 'event':
      return Calendar;
    case 'news':
      return Newspaper;
    case 'program':
      return Layers;
    case 'team':
      return UserCheck;
    case 'faq':
      return HelpCircle;
  }
}

export const AdminDraftCenter: React.FC = () => {
  const { currentUser, addToast, refreshData, setAdminTab } = useApp();

  const [activeTab, setActiveTab] = useState<DraftTabKey>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'last_7_days' | 'last_30_days'>('all');
  const [sortBy, setSortBy] = useState<'recently_updated' | 'newest' | 'oldest' | 'title_asc'>('recently_updated');
  const [page, setPage] = useState(1);
  const limit = 15;

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<DraftListResponse>({
    stats: EMPTY_STATS,
    categories: [],
    items: [],
    total: 0,
    page: 1,
    limit,
    totalPages: 1,
    allowedTypes: []
  });

  // Preview, Edit, Publish, Delete modal state
  const [previewDraft, setPreviewDraft] = useState<DraftRecord | null>(null);
  const [editingDraft, setEditingDraft] = useState<DraftRecord | null>(null);
  const [editForm, setEditForm] = useState<Record<string, any>>({});
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const [publishTarget, setPublishTarget] = useState<{
    draft: DraftRecord;
    savePendingEdits?: boolean;
  } | null>(null);
  const [publishing, setPublishing] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DraftRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [duplicatingKey, setDuplicatingKey] = useState<string | null>(null);

  // Nested Form Designers for Event / Program drafts
  const [designingEvent, setDesigningEvent] = useState<EventItem | null>(null);
  const [designingProgram, setDesigningProgram] = useState<Program | null>(null);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadDrafts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        tab: activeTab,
        category: categoryFilter,
        dateFilter,
        sort: sortBy,
        page: String(page),
        limit: String(limit)
      });
      if (debouncedSearch.trim()) {
        params.set('search', debouncedSearch.trim());
      }
      const res = await authFetch(`/api/admin/drafts?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not load Draft Center records.');
      }
      setData(json);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load Draft Center.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, categoryFilter, dateFilter, sortBy, page, limit, debouncedSearch]);

  useEffect(() => {
    loadDrafts();
  }, [loadDrafts]);

  const allowedSet = useMemo(() => new Set(data.allowedTypes), [data.allowedTypes]);

  const availableTabs = useMemo(() => {
    const tabs: { key: DraftTabKey; label: string; count?: number }[] = [
      { key: 'all', label: 'All Drafts', count: data.stats.totalDrafts }
    ];
    if (allowedSet.size === 0 || allowedSet.has('event')) {
      tabs.push({ key: 'event', label: 'Events', count: data.stats.draftEvents });
    }
    if (allowedSet.size === 0 || allowedSet.has('news')) {
      tabs.push({ key: 'news', label: 'News', count: data.stats.draftNews });
    }
    if (allowedSet.size === 0 || allowedSet.has('program')) {
      tabs.push({ key: 'program', label: 'Programs', count: data.stats.draftPrograms });
    }
    if (allowedSet.size === 0 || allowedSet.has('team') || allowedSet.has('faq')) {
      tabs.push({ key: 'other', label: 'Other Content', count: data.stats.otherDrafts });
    }
    tabs.push({ key: 'recently_updated', label: 'Recently Updated', count: data.stats.recentlyUpdated });
    if (allowedSet.size === 0 || allowedSet.has('program')) {
      tabs.push({ key: 'archived', label: 'Archived', count: data.stats.archivedPrograms });
    }
    return tabs;
  }, [allowedSet, data.stats]);

  const switchTab = (tab: DraftTabKey) => {
    setActiveTab(tab);
    setCategoryFilter('All');
    setPage(1);
  };

  const openEditModal = async (item: DraftRecord) => {
    try {
      const res = await authFetch(`/api/admin/drafts/${item.type}/${item.id}`);
      const json = await res.json();
      const fresh: DraftRecord = res.ok && json.draft ? json.draft : item;
      const rec = fresh.record || {};

      if (fresh.type === 'event') {
        setEditForm({
          title: rec.title || '',
          slug: rec.slug || '',
          category: rec.category || 'Summit',
          date: rec.date || new Date().toISOString().slice(0, 10),
          time: rec.time || '10:00 AM',
          location: rec.location || '',
          isVirtual: Boolean(rec.isVirtual),
          capacity: rec.capacity ?? 100,
          showCapacity: rec.showCapacity !== false,
          waitlistEnabled: Boolean(rec.waitlistEnabled),
          registrationUrl: rec.registrationUrl || '',
          coverImage: rec.coverImage || rec.image || '',
          imageAlt: rec.imageAlt || '',
          description: rec.description || '',
          autoIssueCertificate: Boolean(rec.autoIssueCertificate),
          certificateDefaultType: rec.certificateDefaultType || 'Participation',
          certificateDefaultRole: rec.certificateDefaultRole || 'Official Delegate'
        });
      } else if (fresh.type === 'news') {
        setEditForm({
          title: rec.title || '',
          slug: rec.slug || '',
          category: rec.category || 'Announcement',
          author: rec.author || currentUser?.name || 'Council Secretariat',
          authorRole: rec.authorRole || 'Editorial Board',
          publishedAt: rec.publishedAt ? String(rec.publishedAt).slice(0, 10) : new Date().toISOString().slice(0, 10),
          readTimeMinutes: rec.readTimeMinutes || '',
          featured: Boolean(rec.featured),
          coverImage: rec.coverImage || '',
          imageAlt: rec.imageAlt || '',
          summary: rec.summary || '',
          content: rec.content || '',
          tagsText: Array.isArray(rec.tags) ? rec.tags.join(', ') : '',
          seoTitle: rec.seoTitle || '',
          seoDescription: rec.seoDescription || '',
          seoKeywordsText: Array.isArray(rec.seoKeywords) ? rec.seoKeywords.join(', ') : '',
          canonicalUrl: rec.canonicalUrl || ''
        });
      } else if (fresh.type === 'program') {
        setEditForm({
          title: rec.title || '',
          slug: rec.slug || '',
          category: rec.category || 'Leadership',
          startDate: rec.startDate || '',
          endDate: rec.endDate || '',
          targetAudience: rec.targetAudience || '',
          featured: Boolean(rec.featured),
          status: rec.status === 'Archived' ? 'Archived' : 'Draft',
          applicationStatus: rec.applicationStatus || 'open',
          applyButtonText: rec.applyButtonText || '',
          applicationStatusNote: rec.applicationStatusNote || '',
          coverImage: rec.coverImage || '',
          imageAlt: rec.imageAlt || '',
          shortDescription: rec.shortDescription || '',
          fullDescription: rec.fullDescription || '',
          curriculumText: Array.isArray(rec.curriculumHighlights) ? rec.curriculumHighlights.join('\n') : '',
          capacity: rec.capacity ?? 0,
          showCapacity: rec.showCapacity !== false,
          waitlistEnabled: Boolean(rec.waitlistEnabled)
        });
      } else if (fresh.type === 'team') {
        setEditForm({
          name: rec.name || '',
          position: rec.position || '',
          department: rec.department || 'Executive Board',
          displayOrder: rec.displayOrder ?? 1,
          email: rec.email || '',
          linkedinUrl: rec.linkedinUrl || '',
          twitterUrl: rec.twitterUrl || '',
          image: rec.image || '',
          imageAlt: rec.imageAlt || '',
          bio: rec.bio || ''
        });
      } else if (fresh.type === 'faq') {
        setEditForm({
          category: rec.category || 'About NexGen Council',
          displayOrder: rec.displayOrder ?? 1,
          question: rec.question || '',
          answer: rec.answer || ''
        });
      }

      setEditingDraft(fresh);
      setHasUnsavedChanges(false);
    } catch {
      addToast('Could not open draft editor.', 'error');
    }
  };

  const updateField = (key: string, val: any) => {
    setEditForm(prev => ({ ...prev, [key]: val }));
    setHasUnsavedChanges(true);
  };

  const buildUpdatePayload = (draft: DraftRecord, form: Record<string, any>) => {
    if (draft.type === 'event') {
      return {
        title: form.title,
        slug: form.slug,
        category: form.category,
        date: form.date,
        time: form.time,
        location: form.location,
        isVirtual: Boolean(form.isVirtual),
        capacity: Math.max(0, Math.floor(Number(form.capacity) || 0)),
        showCapacity: Boolean(form.showCapacity),
        waitlistEnabled: Boolean(form.waitlistEnabled),
        registrationUrl: form.registrationUrl,
        coverImage: form.coverImage,
        image: form.coverImage,
        imageAlt: form.imageAlt,
        description: form.description,
        autoIssueCertificate: Boolean(form.autoIssueCertificate),
        certificateDefaultType: form.certificateDefaultType,
        certificateDefaultRole: form.certificateDefaultRole
      };
    }
    if (draft.type === 'news') {
      return {
        title: form.title,
        slug: form.slug,
        category: form.category,
        author: form.author,
        authorRole: form.authorRole,
        publishedAt: form.publishedAt,
        readTimeMinutes: form.readTimeMinutes ? Math.max(1, Number(form.readTimeMinutes)) : undefined,
        featured: Boolean(form.featured),
        coverImage: form.coverImage,
        imageAlt: form.imageAlt,
        summary: form.summary,
        content: form.content,
        tags: String(form.tagsText || '').split(',').map(s => s.trim()).filter(Boolean),
        seoTitle: form.seoTitle,
        seoDescription: form.seoDescription,
        seoKeywords: String(form.seoKeywordsText || '').split(',').map(s => s.trim()).filter(Boolean),
        canonicalUrl: form.canonicalUrl
      };
    }
    if (draft.type === 'program') {
      return {
        title: form.title,
        slug: form.slug,
        category: form.category,
        startDate: form.startDate,
        endDate: form.endDate,
        targetAudience: form.targetAudience,
        featured: Boolean(form.featured),
        status: form.status === 'Archived' ? 'Archived' : 'Draft',
        applicationStatus: form.applicationStatus,
        applyButtonText: form.applyButtonText,
        applicationStatusNote: form.applicationStatusNote,
        coverImage: form.coverImage,
        imageAlt: form.imageAlt,
        shortDescription: form.shortDescription,
        fullDescription: form.fullDescription,
        curriculumHighlights: String(form.curriculumText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
        capacity: Math.max(0, Math.floor(Number(form.capacity) || 0)),
        showCapacity: Boolean(form.showCapacity),
        waitlistEnabled: Boolean(form.waitlistEnabled)
      };
    }
    if (draft.type === 'team') {
      return {
        name: form.name,
        position: form.position,
        department: form.department,
        displayOrder: Math.max(1, Math.floor(Number(form.displayOrder) || 1)),
        email: form.email,
        linkedinUrl: form.linkedinUrl,
        twitterUrl: form.twitterUrl,
        image: form.image,
        imageAlt: form.imageAlt,
        bio: form.bio
      };
    }
    return {
      category: form.category,
      displayOrder: Math.max(1, Math.floor(Number(form.displayOrder) || 1)),
      question: form.question,
      answer: form.answer
    };
  };

  const persistDraftEdits = async (): Promise<DraftRecord | null> => {
    if (!editingDraft) return null;
    const payload = buildUpdatePayload(editingDraft, editForm);
    const res = await authFetch(`/api/admin/drafts/${editingDraft.type}/${editingDraft.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Could not save draft changes.');
    }
    return json.draft as DraftRecord;
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDraft || savingDraft) return;
    setSavingDraft(true);
    try {
      await persistDraftEdits();
      setHasUnsavedChanges(false);
      setEditingDraft(null);
      addToast('Draft updated and kept unpublished in Draft Center.', 'success');
      await Promise.all([loadDrafts(), refreshData()]);
    } catch (err: any) {
      addToast(err?.message || 'Failed to save draft.', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const requestCloseEditor = () => {
    if (hasUnsavedChanges) {
      setDiscardConfirmOpen(true);
      return;
    }
    setEditingDraft(null);
  };

  const handleConfirmPublish = async () => {
    if (!publishTarget || publishing) return;
    setPublishing(true);
    try {
      const { draft, savePendingEdits } = publishTarget;
      if (savePendingEdits && editingDraft && editingDraft.id === draft.id) {
        await persistDraftEdits();
      }
      const res = await authFetch(`/api/admin/drafts/${draft.type}/${draft.id}/publish`, {
        method: 'POST'
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not publish item.');
      }
      addToast(`"${draft.title}" is now published live on NexGen Council.`, 'success');
      setPublishTarget(null);
      if (editingDraft?.id === draft.id) {
        setHasUnsavedChanges(false);
        setEditingDraft(null);
      }
      if (previewDraft?.id === draft.id) {
        setPreviewDraft(null);
      }
      await Promise.all([loadDrafts(), refreshData()]);
    } catch (err: any) {
      addToast(err?.message || 'Publish failed.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleDuplicateDraft = async (draft: DraftRecord) => {
    const key = `${draft.type}:${draft.id}`;
    setDuplicatingKey(key);
    try {
      const res = await authFetch(`/api/admin/drafts/${draft.type}/${draft.id}/duplicate`, {
        method: 'POST'
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not duplicate draft.');
      }
      addToast(`Duplicated "${draft.title}" as a new draft.`, 'success');
      await Promise.all([loadDrafts(), refreshData()]);
    } catch (err: any) {
      addToast(err?.message || 'Duplicate failed.', 'error');
    } finally {
      setDuplicatingKey(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/admin/drafts/${deleteTarget.type}/${deleteTarget.id}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not delete draft.');
      }
      addToast(`Deleted draft "${deleteTarget.title}".`, 'info');
      if (previewDraft?.id === deleteTarget.id) setPreviewDraft(null);
      if (editingDraft?.id === deleteTarget.id) {
        setHasUnsavedChanges(false);
        setEditingDraft(null);
      }
      setDeleteTarget(null);
      await Promise.all([loadDrafts(), refreshData()]);
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleQuickArchiveToggle = async (draft: DraftRecord) => {
    if (draft.type !== 'program') return;
    const targetStatus = draft.isArchived ? 'Draft' : 'Archived';
    try {
      const res = await authFetch(`/api/admin/drafts/program/${draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: targetStatus })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Status update failed.');
      addToast(
        targetStatus === 'Archived'
          ? `Moved "${draft.title}" to Archived.`
          : `Restored "${draft.title}" to Drafts.`,
        'success'
      );
      await Promise.all([loadDrafts(), refreshData()]);
    } catch (err: any) {
      addToast(err?.message || 'Could not update archive status.', 'error');
    }
  };

  const hasActiveFilters =
    Boolean(debouncedSearch.trim()) ||
    categoryFilter !== 'All' ||
    dateFilter !== 'all' ||
    sortBy !== 'recently_updated';

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-lg border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-serif font-bold tracking-tight">Draft Center</h1>
              <span className="px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-300 border border-amber-400/30 text-[11px] font-bold">
                {data.stats.totalDrafts} Unpublished
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Review, edit, preview, duplicate, archive, or publish unpublished content created from Admin AI or module editors. Drafts are strictly excluded from the public website until published.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(currentUser?.role === 'SUPER_ADMIN' || currentUser?.role === 'ADMIN') && (
            <button
              type="button"
              onClick={() => setAdminTab('admin-ai')}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Create Draft with AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadDrafts}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => switchTab('all')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            activeTab === 'all'
              ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
          }`}
        >
          <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'all' ? 'text-indigo-200' : 'text-slate-500'}`}>
            Total Drafts
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.totalDrafts}</div>
        </button>

        {(allowedSet.size === 0 || allowedSet.has('event')) && (
          <button
            type="button"
            onClick={() => switchTab('event')}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeTab === 'event'
                ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
            }`}
          >
            <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'event' ? 'text-indigo-200' : 'text-slate-500'}`}>
              Draft Events
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.draftEvents}</div>
          </button>
        )}

        {(allowedSet.size === 0 || allowedSet.has('news')) && (
          <button
            type="button"
            onClick={() => switchTab('news')}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeTab === 'news'
                ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
            }`}
          >
            <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'news' ? 'text-indigo-200' : 'text-slate-500'}`}>
              Draft News
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.draftNews}</div>
          </button>
        )}

        {(allowedSet.size === 0 || allowedSet.has('program')) && (
          <button
            type="button"
            onClick={() => switchTab('program')}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeTab === 'program'
                ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
            }`}
          >
            <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'program' ? 'text-indigo-200' : 'text-slate-500'}`}>
              Draft Programs
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.draftPrograms}</div>
          </button>
        )}

        {(allowedSet.size === 0 || allowedSet.has('team') || allowedSet.has('faq')) && (
          <button
            type="button"
            onClick={() => switchTab('other')}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeTab === 'other'
                ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
                : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
            }`}
          >
            <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'other' ? 'text-indigo-200' : 'text-slate-500'}`}>
              Other Drafts
            </div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.otherDrafts}</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => switchTab('recently_updated')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            activeTab === 'recently_updated'
              ? 'bg-indigo-950 text-white border-indigo-900 shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-indigo-300'
          }`}
        >
          <div className={`text-[11px] font-semibold uppercase tracking-wider ${activeTab === 'recently_updated' ? 'text-indigo-200' : 'text-slate-500'}`}>
            Updated 7d · Today: {data.stats.createdToday}
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{data.stats.recentlyUpdated}</div>
        </button>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
          {availableTabs.map(t => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => switchTab(t.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer ${
                  active
                    ? 'bg-indigo-950 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="Search title, summary, creator, or category..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-900/20"
            />
          </div>

          <div className="relative">
            <select
              value={categoryFilter}
              onChange={e => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 font-medium"
            >
              <option value="All">All Categories</option>
              {data.categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={dateFilter}
              onChange={e => {
                setDateFilter(e.target.value as any);
                setPage(1);
              }}
              aria-label="Filter by created date"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 font-medium"
            >
              <option value="all">All Dates</option>
              <option value="today">Created Today</option>
              <option value="last_7_days">Last 7 Days</option>
              <option value="last_30_days">Last 30 Days</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={e => {
                setSortBy(e.target.value as any);
                setPage(1);
              }}
              aria-label="Sort drafts"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 font-medium"
            >
              <option value="recently_updated">Recently Updated</option>
              <option value="newest">Newest Created</option>
              <option value="oldest">Oldest Created</option>
              <option value="title_asc">Title A–Z</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setCategoryFilter('All');
                  setDateFilter('all');
                  setSortBy('recently_updated');
                  setPage(1);
                }}
                className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
                title="Clear all filters"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-rose-900 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={loadDrafts}
            className="px-3.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map(n => (
            <div key={n} className="bg-white rounded-2xl border border-slate-200 p-5 animate-pulse flex gap-4">
              <div className="w-24 h-20 rounded-xl bg-slate-200 shrink-0" />
              <div className="flex-1 space-y-2.5">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-5 w-3/4 bg-slate-200 rounded" />
                <div className="h-3 w-full bg-slate-100 rounded" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !errorMsg && data.items.length === 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 sm:p-14 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FileText className="w-7 h-7" />
          </div>
          <h3 className="font-serif font-bold text-lg text-slate-900">
            {hasActiveFilters
              ? 'No matching drafts found'
              : activeTab === 'archived'
                ? 'No archived programs'
                : 'No unpublished drafts here'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {hasActiveFilters
              ? 'Try clearing your search or category/date filters to see all available drafts.'
              : 'Whenever you create a draft event, news article, program, inactive team profile, or hidden FAQ — or ask Admin AI to prepare content — it appears here automatically.'}
          </p>
        </div>
      )}

      {/* Draft Items List */}
      {!loading && data.items.length > 0 && (
        <div className="space-y-3">
          {data.items.map(item => {
            const TypeIcon = getTypeIcon(item.type);
            const dupBusy = duplicatingKey === `${item.type}:${item.id}`;
            return (
              <article
                key={`${item.type}:${item.id}`}
                className="bg-white rounded-2xl border border-slate-200 hover:border-indigo-300/80 p-4 sm:p-5 shadow-xs transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={e => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-24 h-20 sm:w-28 sm:h-22 rounded-xl object-cover bg-slate-100 border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                      <TypeIcon className="w-7 h-7" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 ${TYPE_BADGE_STYLES[item.type]}`}
                      >
                        <TypeIcon className="w-3 h-3" />
                        {item.typeLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${STATUS_BADGE_STYLES[item.statusLabel]}`}
                      >
                        {item.statusLabel}
                      </span>
                      {item.category && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold">
                          {item.category}
                        </span>
                      )}
                    </div>

                    <h3 className="font-serif font-bold text-base sm:text-lg text-slate-900 leading-snug break-words">
                      {item.title}
                    </h3>

                    {item.summary && (
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed break-words">
                        {item.summary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-0.5">
                      <span>
                        By <strong className="text-slate-700 font-semibold">{item.authorOrCreator}</strong>
                        {item.updatedByName && item.updatedByName !== item.authorOrCreator && (
                          <> · Edited by <strong className="text-slate-700 font-semibold">{item.updatedByName}</strong></>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        Updated {formatDateTime(item.updatedAt)}
                      </span>
                      <span>Created {formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 lg:justify-end shrink-0 border-t lg:border-t-0 border-slate-100 pt-3 lg:pt-0">
                  <button
                    type="button"
                    onClick={() => setPreviewDraft(item)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    <span>Preview</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPublishTarget({ draft: item })}
                    className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Publish</span>
                  </button>

                  <button
                    type="button"
                    disabled={dupBusy}
                    onClick={() => handleDuplicateDraft(item)}
                    className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
                    title="Duplicate as new draft"
                  >
                    {dupBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>

                  {item.type === 'program' && (
                    <button
                      type="button"
                      onClick={() => handleQuickArchiveToggle(item)}
                      className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                      title={item.isArchived ? 'Restore from Archive to Draft' : 'Move to Archived'}
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Delete draft permanently"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 px-1 text-xs text-slate-600">
              <span>
                Showing page <strong>{data.page}</strong> of <strong>{data.totalPages}</strong> ({data.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage(p => Math.min(data.totalPages, p + 1))}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PRIVATE READ-ONLY PREVIEW MODAL */}
      {previewDraft && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl my-8 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-950 text-xs font-bold">
                <Eye className="w-4 h-4 text-amber-700" />
                <span>Private Draft Preview — Not Visible Publicly</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDraft(null)}
                className="p-1 text-amber-900 hover:text-slate-900 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 sm:p-8 overflow-y-auto space-y-5 text-sm text-slate-700">
              {previewDraft.imageUrl && (
                <img
                  src={previewDraft.imageUrl}
                  alt={previewDraft.record?.imageAlt || previewDraft.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-80 object-cover rounded-2xl border border-slate-200 bg-slate-100"
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase ${TYPE_BADGE_STYLES[previewDraft.type]}`}>
                  {previewDraft.typeLabel}
                </span>
                <span className={`px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase ${STATUS_BADGE_STYLES[previewDraft.statusLabel]}`}>
                  {previewDraft.statusLabel}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  {previewDraft.category}
                </span>
              </div>

              <h2 className="text-2xl font-serif font-bold text-slate-900 leading-tight">
                {previewDraft.title}
              </h2>

              {/* Type-specific rich preview */}
              {previewDraft.type === 'event' && (() => {
                const evt = previewDraft.record as EventItem;
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                      <div className="flex items-center gap-2"><Calendar className="w-4 h-4 text-indigo-600" /><span><strong>Date:</strong> {evt.date || 'TBD'}</span></div>
                      <div className="flex items-center gap-2"><Clock className="w-4 h-4 text-indigo-600" /><span><strong>Time:</strong> {evt.time || 'TBD'}</span></div>
                      <div className="flex items-center gap-2">
                        {evt.isVirtual ? <Video className="w-4 h-4 text-indigo-600" /> : <MapPin className="w-4 h-4 text-indigo-600" />}
                        <span><strong>Venue:</strong> {evt.location} {evt.isVirtual ? '(Virtual)' : '(In-Person)'}</span>
                      </div>
                      <div className="flex items-center gap-2"><Users className="w-4 h-4 text-indigo-600" /><span><strong>Capacity:</strong> {evt.capacity ? `${evt.capacity} seats` : 'Unlimited'}</span></div>
                    </div>
                    <FormattedText content={evt.description} />
                  </div>
                );
              })()}

              {previewDraft.type === 'news' && (() => {
                const art = previewDraft.record as NewsItem;
                return (
                  <div className="space-y-4">
                    <div className="text-xs text-slate-500 flex flex-wrap gap-3">
                      <span><strong>Author:</strong> {art.author} ({art.authorRole || 'Editorial Board'})</span>
                      <span><strong>Slug:</strong> /{art.slug}</span>
                      <span><strong>Date:</strong> {art.publishedAt ? art.publishedAt.slice(0, 10) : 'TBD'}</span>
                    </div>
                    {art.summary && (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 italic">
                        {art.summary}
                      </div>
                    )}
                    <FormattedText content={art.content} />
                    {Array.isArray(art.tags) && art.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-2">
                        {art.tags.map(t => (
                          <span key={t} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1">
                            <Tag className="w-3 h-3" /> {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {(art.seoTitle || art.seoDescription) && (
                      <div className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100 space-y-1 text-xs">
                        <div className="font-bold text-indigo-950 flex items-center gap-1.5"><Globe className="w-3.5 h-3.5" /> SEO Metadata Preview</div>
                        <div className="font-semibold text-blue-800">{art.seoTitle || art.title}</div>
                        <div className="text-slate-600">{art.seoDescription || art.summary}</div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {previewDraft.type === 'program' && (() => {
                const prg = previewDraft.record as Program;
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                      <div><strong>Schedule:</strong> {prg.startDate || 'Flexible'} – {prg.endDate || 'Ongoing'}</div>
                      <div><strong>Eligibility / Audience:</strong> {prg.targetAudience || 'Open cohort'}</div>
                      <div><strong>Application Mode:</strong> {prg.applicationStatus || 'open'} ({prg.applyButtonText || 'Apply Now'})</div>
                      <div><strong>Slug:</strong> /programs/{prg.slug}</div>
                    </div>
                    <p className="text-sm font-medium text-slate-800">{prg.shortDescription}</p>
                    <FormattedText content={prg.fullDescription} />
                    {Array.isArray(prg.curriculumHighlights) && prg.curriculumHighlights.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Curriculum Highlights</div>
                        <ul className="list-disc pl-5 text-xs space-y-1 text-slate-700">
                          {prg.curriculumHighlights.map((h, i) => <li key={i}>{h}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })()}

              {previewDraft.type === 'team' && (() => {
                const mem = previewDraft.record as TeamMember;
                return (
                  <div className="space-y-3">
                    <div className="text-sm font-semibold text-indigo-900">{mem.position} · {mem.department}</div>
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{mem.bio || 'No biography provided yet.'}</p>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-4">
                      {mem.email && <span>Email: {mem.email}</span>}
                      <span>Display Order: #{mem.displayOrder}</span>
                    </div>
                  </div>
                );
              })()}

              {previewDraft.type === 'faq' && (() => {
                const faq = previewDraft.record as FaqItem;
                return (
                  <div className="space-y-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                      {faq.answer}
                    </div>
                    <div className="text-xs text-slate-500">Display Order: #{faq.displayOrder}</div>
                  </div>
                );
              })()}
            </div>

            <div className="p-5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPreviewDraft(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Close Preview
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewDraft;
                    setPreviewDraft(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Draft</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPublishTarget({ draft: previewDraft })}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Publish Live</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED FULL EDIT MODAL */}
      {editingDraft && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget) requestCloseEditor();
          }}
        >
          <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl my-8 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${TYPE_BADGE_STYLES[editingDraft.type]}`}>
                    {editingDraft.typeLabel}
                  </span>
                  {hasUnsavedChanges && (
                    <span className="text-[11px] font-semibold text-amber-700">• Unsaved changes</span>
                  )}
                </div>
                <h3 className="font-serif font-bold text-lg text-slate-900 mt-0.5">
                  Edit Draft: {editingDraft.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={requestCloseEditor}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close draft editor"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDraft} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {editingDraft.type === 'event' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Event Title *</label>
                      <input
                        type="text"
                        required
                        value={editForm.title || ''}
                        onChange={e => updateField('title', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={editForm.category || 'Summit'}
                        onChange={e => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="Summit">Summit</option>
                        <option value="Workshop">Workshop</option>
                        <option value="Panel Discussion">Panel Discussion</option>
                        <option value="Forum">Forum</option>
                        <option value="Symposium">Symposium</option>
                        <option value="Community Drive">Community Drive</option>
                        <option value="General">General</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Event Date *</label>
                      <input
                        type="date"
                        required
                        value={editForm.date || ''}
                        onChange={e => updateField('date', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Event Time</label>
                      <input
                        type="text"
                        value={editForm.time || ''}
                        onChange={e => updateField('time', e.target.value)}
                        placeholder="e.g. 10:00 AM - 4:00 PM"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Capacity (0 = Unlimited)</label>
                      <input
                        type="number"
                        min={0}
                        value={editForm.capacity ?? 0}
                        onChange={e => updateField('capacity', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Location / Venue *</label>
                      <input
                        type="text"
                        required
                        value={editForm.location || ''}
                        onChange={e => updateField('location', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">URL Slug</label>
                      <input
                        type="text"
                        value={editForm.slug || ''}
                        onChange={e => updateField('slug', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.isVirtual)}
                        onChange={e => updateField('isVirtual', e.target.checked)}
                      />
                      <span className="font-semibold text-slate-700">Virtual / Online Event</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.showCapacity !== false}
                        onChange={e => updateField('showCapacity', e.target.checked)}
                      />
                      <span className="font-semibold text-slate-700">Show Capacity Counter</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.waitlistEnabled)}
                        onChange={e => updateField('waitlistEnabled', e.target.checked)}
                      />
                      <span className="font-semibold text-slate-700">Enable Priority Waitlist</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setDesigningEvent(editingDraft.record as EventItem)}
                      className="ml-auto px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Registration Form Builder</span>
                    </button>
                  </div>

                  <ImageUploader
                    value={editForm.coverImage || ''}
                    onChange={url => updateField('coverImage', url)}
                    label="Event Cover Image"
                    suggestedName={editForm.slug || editForm.title || ''}
                    entityType="event"
                  />

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Image Alt Text</label>
                    <input
                      type="text"
                      value={editForm.imageAlt || ''}
                      onChange={e => updateField('imageAlt', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Event Description (Rich Text)</label>
                    <RichTextEditor
                      value={editForm.description || ''}
                      onChange={html => updateField('description', html)}
                    />
                  </div>
                </>
              )}

              {editingDraft.type === 'news' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Article Headline *</label>
                      <input
                        type="text"
                        required
                        value={editForm.title || ''}
                        onChange={e => updateField('title', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">URL Slug</label>
                      <input
                        type="text"
                        value={editForm.slug || ''}
                        onChange={e => updateField('slug', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <input
                        type="text"
                        value={editForm.category || ''}
                        onChange={e => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Author</label>
                      <input
                        type="text"
                        value={editForm.author || ''}
                        onChange={e => updateField('author', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Publication Date</label>
                      <input
                        type="date"
                        value={editForm.publishedAt || ''}
                        onChange={e => updateField('publishedAt', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <ImageUploader
                    value={editForm.coverImage || ''}
                    onChange={url => updateField('coverImage', url)}
                    label="Featured Cover Image"
                    suggestedName={editForm.slug || editForm.title || ''}
                    entityType="news"
                  />

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Summary *</label>
                    <textarea
                      rows={2}
                      required
                      value={editForm.summary || ''}
                      onChange={e => updateField('summary', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Article Content (Rich Text)</label>
                    <RichTextEditor
                      value={editForm.content || ''}
                      onChange={html => updateField('content', html)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Tags (comma-separated)</label>
                      <input
                        type="text"
                        value={editForm.tagsText || ''}
                        onChange={e => updateField('tagsText', e.target.value)}
                        placeholder="Youth Leadership, Summit, Policy"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">SEO Title</label>
                      <input
                        type="text"
                        value={editForm.seoTitle || ''}
                        onChange={e => updateField('seoTitle', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">SEO Description</label>
                    <textarea
                      rows={2}
                      value={editForm.seoDescription || ''}
                      onChange={e => updateField('seoDescription', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </>
              )}

              {editingDraft.type === 'program' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Program Title *</label>
                      <input
                        type="text"
                        required
                        value={editForm.title || ''}
                        onChange={e => updateField('title', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={editForm.category || 'Leadership'}
                        onChange={e => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="Leadership">Leadership</option>
                        <option value="Technology">Technology</option>
                        <option value="Community">Community</option>
                        <option value="Advocacy">Advocacy</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Start Date</label>
                      <input
                        type="text"
                        value={editForm.startDate || ''}
                        onChange={e => updateField('startDate', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">End Date</label>
                      <input
                        type="text"
                        value={editForm.endDate || ''}
                        onChange={e => updateField('endDate', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Unpublished State</label>
                      <select
                        value={editForm.status || 'Draft'}
                        onChange={e => updateField('status', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="Draft">Draft</option>
                        <option value="Archived">Archived</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Eligibility / Target Audience</label>
                      <input
                        type="text"
                        value={editForm.targetAudience || ''}
                        onChange={e => updateField('targetAudience', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Application Mode</label>
                      <select
                        value={editForm.applicationStatus || 'open'}
                        onChange={e => updateField('applicationStatus', e.target.value as ProgramApplicationStatus)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      >
                        <option value="open">Open (Apply Active)</option>
                        <option value="coming_soon">Coming Soon</option>
                        <option value="closed">Applications Closed</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.featured)}
                        onChange={e => updateField('featured', e.target.checked)}
                      />
                      <span className="font-semibold text-slate-700">Featured Flagship Program</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setDesigningProgram(editingDraft.record as Program)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Application Form Designer</span>
                    </button>
                  </div>

                  <ImageUploader
                    value={editForm.coverImage || ''}
                    onChange={url => updateField('coverImage', url)}
                    label="Program Cover Image"
                    suggestedName={editForm.slug || editForm.title || ''}
                    entityType="program"
                  />

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Short Description *</label>
                    <textarea
                      rows={2}
                      required
                      value={editForm.shortDescription || ''}
                      onChange={e => updateField('shortDescription', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Full Description (Rich Text)</label>
                    <RichTextEditor
                      value={editForm.fullDescription || ''}
                      onChange={html => updateField('fullDescription', html)}
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Curriculum Highlights (one per line)</label>
                    <textarea
                      rows={3}
                      value={editForm.curriculumText || ''}
                      onChange={e => updateField('curriculumText', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </>
              )}

              {editingDraft.type === 'team' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={editForm.name || ''}
                        onChange={e => updateField('name', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Position Title *</label>
                      <input
                        type="text"
                        required
                        value={editForm.position || ''}
                        onChange={e => updateField('position', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Department</label>
                      <input
                        type="text"
                        value={editForm.department || ''}
                        onChange={e => updateField('department', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Display Order</label>
                      <input
                        type="number"
                        min={1}
                        value={editForm.displayOrder ?? 1}
                        onChange={e => updateField('displayOrder', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>
                  <ImageUploader
                    value={editForm.image || ''}
                    onChange={url => updateField('image', url)}
                    label="Profile Portrait"
                    suggestedName={editForm.name || ''}
                    entityType="team"
                  />
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Biography</label>
                    <textarea
                      rows={4}
                      value={editForm.bio || ''}
                      onChange={e => updateField('bio', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </>
              )}

              {editingDraft.type === 'faq' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <input
                        type="text"
                        value={editForm.category || ''}
                        onChange={e => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Display Order</label>
                      <input
                        type="number"
                        min={1}
                        value={editForm.displayOrder ?? 1}
                        onChange={e => updateField('displayOrder', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Question *</label>
                    <input
                      type="text"
                      required
                      value={editForm.question || ''}
                      onChange={e => updateField('question', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Answer *</label>
                    <textarea
                      rows={5}
                      required
                      value={editForm.answer || ''}
                      onChange={e => updateField('answer', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </>
              )}

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={requestCloseEditor}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingDraft}
                    className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                    <span>{savingDraft ? 'Saving...' : 'Save Draft'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={() => setPublishTarget({ draft: editingDraft, savePendingEdits: true })}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Save &amp; Publish Live</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UNSAVED CHANGES CONFIRMATION */}
      {discardConfirmOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h4 className="font-serif font-bold text-lg text-slate-900">Discard unsaved edits?</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              You have unsaved changes in this draft. If you close the editor now, your recent edits will be lost.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDiscardConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscardConfirmOpen(false);
                  setHasUnsavedChanges(false);
                  setEditingDraft(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Discard Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PUBLISH CONFIRMATION DIALOG */}
      {publishTarget && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-serif font-bold text-lg leading-tight">Publish Live to Website?</h4>
                <p className="text-[11px] text-slate-500">{publishTarget.draft.typeLabel}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              You are about to publish <strong className="text-slate-900">"{publishTarget.draft.title}"</strong>. Once published, it will become visible to all public website visitors and search engines, and will move out of the Drafts queue.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={publishing}
                onClick={() => setPublishTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={publishing}
                onClick={handleConfirmPublish}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{publishing ? 'Publishing...' : 'Confirm Publish'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION DIALOG */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-900">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-serif font-bold text-lg leading-tight">Delete Draft Permanently?</h4>
                <p className="text-[11px] text-slate-500">{deleteTarget.typeLabel}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to permanently delete <strong className="text-slate-900">"{deleteTarget.title}"</strong>? This action cannot be undone and will be recorded in the Admin Activity Logs.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nested Form Designers */}
      {designingEvent && (
        <EventFormDesignerModal
          event={designingEvent}
          onClose={() => setDesigningEvent(null)}
          onSaved={async () => {
            await Promise.all([loadDrafts(), refreshData()]);
          }}
        />
      )}
      {designingProgram && (
        <ProgramFormDesignerModal
          program={designingProgram}
          onClose={() => setDesigningProgram(null)}
          onSaved={async () => {
            await Promise.all([loadDrafts(), refreshData()]);
          }}
        />
      )}
    </div>
  );
};
