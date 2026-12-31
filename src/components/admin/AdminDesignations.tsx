import React, { useState, useEffect, useCallback } from 'react';
import { useApp, normalizeUserRole } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import { BrandedSelect } from '../shared/BrandedSelect.tsx';
import { BrandedDatePicker } from '../shared/BrandedDatePicker.tsx';
import {
  Search,
  Download,
  RefreshCw,
  Eye,
  Trash2,
  X,
  CheckCircle2,
  Clock,
  XCircle,
  BookmarkCheck,
  Copy,
  Check,
  MapPin,
  Briefcase,
  Lock,
  Plus,
  ShieldCheck,
  RotateCcw,
  ExternalLink,
  Mail,
  Phone,
  Link2,
  ChevronLeft,
  ChevronRight,
  Users,
  Lightbulb,
  Target,
  FileText,
  Star,
  AlertCircle,
  Save,
  Send,
  MessageCircle
} from 'lucide-react';
import type {
  DesignationApplication,
  DesignationApplicationStatus,
  DesignationApplicationsStats,
  DesignationConfig,
  DesignationTrack
} from '../../types.ts';
import {
  DESIGNATION_STATUS_META,
  RESTRICTED_DESIGNATION_TITLES,
  isRestrictedDesignationTitle
} from '../../lib/designations.ts';

const EMPTY_STATS: DesignationApplicationsStats = {
  total: 0,
  pending: 0,
  under_review: 0,
  shortlisted: 0,
  approved: 0,
  rejected: 0,
  cityTrack: 0,
  coreTrack: 0,
  topCities: []
};

function sanitizeExternalHref(raw?: string): string | null {
  if (!raw || !raw.trim()) return null;
  const clean = raw.trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  if (/^(www\.)?(linkedin|instagram|facebook|x|twitter|github|behance)\.(com|in|pk)\/\S+/i.test(clean)) {
    return `https://${clean}`;
  }
  return null;
}

export const AdminDesignations: React.FC = () => {
  const { addToast, currentUser } = useApp();
  const roleNorm = normalizeUserRole(currentUser?.role);
  const canEdit = ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER'].includes(roleNorm);

  const [subTab, setSubTab] = useState<'applications' | 'catalog'>('applications');

  // Applications list state
  const [items, setItems] = useState<DesignationApplication[]>([]);
  const [stats, setStats] = useState<DesignationApplicationsStats>(EMPTY_STATS);
  const [filterOptions, setFilterOptions] = useState<{ designations: string[]; cities: string[] }>({
    designations: [],
    cities: []
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [total, setTotal] = useState<number>(0);

  // Filters
  const [search, setSearch] = useState<string>('');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [designationFilter, setDesignationFilter] = useState<string>('all');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // Export state
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);

  // Review drawer state
  const [selectedApp, setSelectedApp] = useState<DesignationApplication | null>(null);
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [draftScore, setDraftScore] = useState<string>('');
  const [updatingApp, setUpdatingApp] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notifyNote, setNotifyNote] = useState<string>('');
  const [sendingNotify, setSendingNotify] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkUpdating, setBulkUpdating] = useState<boolean>(false);

  // Catalog Manager state
  const [catalog, setCatalog] = useState<DesignationConfig[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(false);
  const [newRoleTitle, setNewRoleTitle] = useState<string>('');
  const [newRoleTrack, setNewRoleTrack] = useState<DesignationTrack>('core');
  const [newRoleDesc, setNewRoleDesc] = useState<string>('');
  const [addingRole, setAddingRole] = useState<boolean>(false);
  const [togglingRoleId, setTogglingRoleId] = useState<string | null>(null);

  const buildFilterQuery = useCallback(
    (includePaging = true) => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (trackFilter !== 'all') params.set('track', trackFilter);
      if (designationFilter !== 'all') params.set('designation', designationFilter);
      if (cityFilter !== 'all') params.set('city', cityFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (includePaging) {
        params.set('page', String(page));
        params.set('limit', '15');
      }
      return params.toString();
    },
    [search, trackFilter, designationFilter, cityFilter, statusFilter, dateFrom, dateTo, page]
  );

  const fetchApplications = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildFilterQuery(true);
      const res = await authFetch(`/api/admin/applications?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load applications');
      setItems(Array.isArray(data?.items) ? data.items : []);
      setStats(data?.stats || EMPTY_STATS);
      setFilterOptions(data?.filterOptions || { designations: [], cities: [] });
      setTotal(Number(data?.total || 0));
      setTotalPages(Math.max(1, Number(data?.totalPages || 1)));
    } catch (err: any) {
      addToast(err?.message || 'Could not load designation applications.', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildFilterQuery, addToast]);

  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await authFetch('/api/admin/designations');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load designation roles');
      setCatalog(Array.isArray(data?.designations) ? data.designations : []);
    } catch (err: any) {
      addToast(err?.message || 'Could not load roles catalog.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  useEffect(() => {
    if (subTab === 'catalog') {
      fetchCatalog();
    }
  }, [subTab, fetchCatalog]);

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      addToast(`${label} copied.`, 'success');
      setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800);
    } catch {
      addToast('Copy failed — please select manually.', 'info');
    }
  };

  useEffect(() => {
    if (!selectedApp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedApp(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedApp]);

  const openReview = (app: DesignationApplication) => {
    setSelectedApp(app);
    setDraftNotes(app.adminNotes || '');
    setDraftScore(app.score !== null && app.score !== undefined ? String(app.score) : '');
    setNotifyNote('');
  };

  const handleNotifyApplicant = async (app: DesignationApplication) => {
    if (!canEdit) return;
    setSendingNotify(true);
    try {
      const res = await authFetch(`/api/admin/applications/${app.id}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customMessage: notifyNote.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not send email');
      setNotifyNote('');
      addToast(`Status email sent to ${data.sentTo}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to send status email.', 'error');
    } finally {
      setSendingNotify(false);
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const allVisibleSelected = items.length > 0 && items.every(i => selectedIds.includes(i.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(items.map(i => i.id));
      setSelectedIds(prev => prev.filter(id => !visibleSet.has(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...items.map(i => i.id)])));
    }
  };

  const handleBulkStatus = async (status: DesignationApplicationStatus) => {
    if (!canEdit || selectedIds.length === 0) return;
    setBulkUpdating(true);
    let okCount = 0;
    try {
      await Promise.all(
        selectedIds.map(async id => {
          const res = await authFetch(`/api/admin/applications/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
          });
          if (res.ok) okCount++;
        })
      );
      addToast(`Updated ${okCount} application(s) to "${DESIGNATION_STATUS_META[status].label}".`, 'success');
      setSelectedIds([]);
      await fetchApplications();
    } catch {
      addToast('Some applications could not be updated.', 'error');
    } finally {
      setBulkUpdating(false);
    }
  };

  const buildWhatsappHref = (phone: string, app: DesignationApplication) => {
    const digits = phone.replace(/\D/g, '');
    const waNum = digits.startsWith('0') && digits.length === 11 ? `92${digits.slice(1)}` : digits;
    const text = encodeURIComponent(
      `Assalam-o-Alaikum ${app.fullName}, regarding your NexGen leadership application (${app.referenceCode}) for ${app.designation}: `
    );
    return `https://wa.me/${waNum}?text=${text}`;
  };

  const handleUpdateApplication = async (
    id: string,
    payload: { status?: DesignationApplicationStatus; adminNotes?: string; score?: number | null },
    successMsg: string
  ) => {
    if (!canEdit) return;
    setUpdatingApp(true);
    try {
      const res = await authFetch(`/api/admin/applications/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated?.error || 'Update failed');
      setSelectedApp(updated);
      setDraftNotes(updated.adminNotes || '');
      setDraftScore(updated.score !== null && updated.score !== undefined ? String(updated.score) : '');
      addToast(successMsg, 'success');
      await fetchApplications();
    } catch (err: any) {
      addToast(err?.message || 'Could not update application.', 'error');
    } finally {
      setUpdatingApp(false);
    }
  };

  const handleDeleteApplication = async (app: DesignationApplication) => {
    if (!canEdit) return;
    if (!window.confirm(`Delete application ${app.referenceCode} by ${app.fullName}? This cannot be undone.`)) {
      return;
    }
    try {
      const res = await authFetch(`/api/admin/applications/${app.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Delete failed');
      if (selectedApp?.id === app.id) setSelectedApp(null);
      addToast(`Deleted ${app.referenceCode}.`, 'success');
      await fetchApplications();
    } catch (err: any) {
      addToast(err?.message || 'Could not delete application.', 'error');
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    try {
      const qs = buildFilterQuery(false);
      const res = await authFetch(`/api/admin/applications/export?format=${format}${qs ? `&${qs}` : ''}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `nexgen-designation-applications-${dateTag}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      addToast(`Exported applications as ${format.toUpperCase()}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Export failed.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setTrackFilter('all');
    setDesignationFilter('all');
    setCityFilter('all');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const handleAddRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const clean = newRoleTitle.trim();
    if (clean.length < 2) {
      addToast('Enter a valid designation title.', 'error');
      return;
    }
    if (isRestrictedDesignationTitle(clean)) {
      addToast(
        `"${clean}" is hard-locked and excluded (${RESTRICTED_DESIGNATION_TITLES.join(', ')}).`,
        'error'
      );
      return;
    }
    setAddingRole(true);
    try {
      const res = await authFetch('/api/admin/designations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: clean,
          track: newRoleTrack,
          description: newRoleDesc.trim(),
          isActive: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not add role');
      setNewRoleTitle('');
      setNewRoleDesc('');
      addToast(`Added "${data.title}" to open roles.`, 'success');
      await fetchCatalog();
    } catch (err: any) {
      addToast(err?.message || 'Could not add designation.', 'error');
    } finally {
      setAddingRole(false);
    }
  };

  const handleToggleRole = async (role: DesignationConfig) => {
    if (!canEdit || role.isRestricted) return;
    setTogglingRoleId(role.id);
    try {
      const res = await authFetch(`/api/admin/designations/${role.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !role.isActive })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update role');
      addToast(`"${data.title}" is now ${data.isActive ? 'Open' : 'Paused'}.`, 'success');
      await fetchCatalog();
    } catch (err: any) {
      addToast(err?.message || 'Could not toggle role.', 'error');
    } finally {
      setTogglingRoleId(null);
    }
  };

  const handleDeleteRole = async (role: DesignationConfig) => {
    if (!canEdit || role.isRestricted) return;
    if (!window.confirm(`Remove "${role.title}" from the role catalog? Existing applications keep their title.`)) {
      return;
    }
    try {
      const res = await authFetch(`/api/admin/designations/${role.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to remove role');
      addToast(`Removed "${role.title}".`, 'success');
      await fetchCatalog();
    } catch (err: any) {
      addToast(err?.message || 'Could not delete role.', 'error');
    }
  };

  const openRoles = catalog.filter(r => !r.isRestricted);
  const lockedRoles = catalog.filter(r => r.isRestricted);
  const publicApplyUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/apply` : 'https://nexgencouncil.bond/apply';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Designation &amp; Leadership Applications
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review city-wise and organizational applicants, score leadership responses, and manage eligible open roles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopy(publicApplyUrl, 'apply-url', 'Public /apply link')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
          >
            {copiedKey === 'apply-url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
            <span>Copy /apply Link</span>
          </button>

          {canEdit && subTab === 'applications' && (
            <>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('json')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting === 'json' ? 'Exporting...' : 'Export JSON'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => (subTab === 'applications' ? fetchApplications() : fetchCatalog())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(loading || loadingCatalog) ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setSubTab('applications')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'applications'
              ? 'border-indigo-950 text-indigo-950'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Applications ({stats.total})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            subTab === 'catalog'
              ? 'border-indigo-950 text-indigo-950'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Role Catalog Manager</span>
        </button>
      </div>

      {subTab === 'applications' ? (
        <div className="space-y-5">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.total}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {stats.cityTrack} City • {stats.coreTrack} Core
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-amber-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">Pending Review</p>
              <p className="text-2xl font-bold text-amber-800 mt-1 tabular-nums">{stats.pending}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{stats.under_review} under review</p>
            </div>
            <div className="bg-white rounded-2xl border border-indigo-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">Shortlisted</p>
              <p className="text-2xl font-bold text-indigo-900 mt-1 tabular-nums">{stats.shortlisted}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Interview pool</p>
            </div>
            <div className="bg-white rounded-2xl border border-emerald-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Approved</p>
              <p className="text-2xl font-bold text-emerald-800 mt-1 tabular-nums">{stats.approved}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Selected leaders</p>
            </div>
            <div className="bg-white rounded-2xl border border-rose-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">Rejected</p>
              <p className="text-2xl font-bold text-rose-800 mt-1 tabular-nums">{stats.rejected}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Declined</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Top Cities</p>
              {stats.topCities.length === 0 ? (
                <p className="text-xs text-slate-400 mt-2">No submissions yet</p>
              ) : (
                <div className="mt-1.5 space-y-1">
                  {stats.topCities.slice(0, 3).map(c => (
                    <div key={c.city} className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-700 font-medium truncate pr-1">{c.city}</span>
                      <span className="font-bold text-indigo-950 tabular-nums">{c.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Search & Filters */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="lg:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={e => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, phone, email, or NGX-2026-..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <BrandedSelect
                size="sm"
                ariaLabel="Filter by Track"
                value={trackFilter}
                onChange={val => {
                  setTrackFilter(val);
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'All Tracks' },
                  { value: 'city', label: 'City-Wise', badge: 'City' },
                  { value: 'core', label: 'Core / Organizational', badge: 'Core' }
                ]}
              />

              <BrandedSelect
                size="sm"
                ariaLabel="Filter by Designation"
                searchable={filterOptions.designations.length > 5}
                searchPlaceholder="Search role..."
                value={designationFilter}
                onChange={val => {
                  setDesignationFilter(val);
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'All Designations' },
                  ...filterOptions.designations.map(d => ({ value: d, label: d }))
                ]}
              />

              <BrandedSelect
                size="sm"
                ariaLabel="Filter by City"
                searchable={filterOptions.cities.length > 5}
                searchPlaceholder="Search city..."
                value={cityFilter}
                onChange={val => {
                  setCityFilter(val);
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'All Cities' },
                  ...filterOptions.cities.map(c => ({ value: c, label: c }))
                ]}
              />

              <BrandedSelect
                size="sm"
                ariaLabel="Filter by Status"
                value={statusFilter}
                onChange={val => {
                  setStatusFilter(val);
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'pending', label: 'Pending Review' },
                  { value: 'under_review', label: 'Under Review' },
                  { value: 'shortlisted', label: 'Shortlisted' },
                  { value: 'approved', label: 'Approved' },
                  { value: 'rejected', label: 'Rejected' }
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 font-medium">Date Range:</span>
                <BrandedDatePicker
                  size="sm"
                  ariaLabel="Filter start date"
                  placeholder="From date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={val => {
                    setDateFrom(val);
                    setPage(1);
                  }}
                />
                <span className="text-slate-400 font-medium">to</span>
                <BrandedDatePicker
                  size="sm"
                  ariaLabel="Filter end date"
                  placeholder="To date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={val => {
                    setDateTo(val);
                    setPage(1);
                  }}
                />
              </div>

              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            </div>
          </div>

          {/* Applications Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4, 5].map(n => (
                  <div key={n} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800">No Designation Applications Found</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {stats.total === 0
                    ? 'Share the public /apply page link to begin receiving City-Wise and Core leadership applications.'
                    : 'No applications match your active filters. Try clearing filters or changing your search query.'}
                </p>
              </div>
            ) : (
              <>
                {canEdit && selectedIds.length > 0 && (
                  <div className="px-4 py-2.5 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">
                      {selectedIds.length} selected
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('shortlisted')}
                        className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-600 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Shortlist
                      </button>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('under_review')}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Under Review
                      </button>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('approved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={bulkUpdating}
                        onClick={() => handleBulkStatus('rejected')}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedIds([])}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 font-semibold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                      <tr>
                        {canEdit && (
                          <th className="py-3 pl-4 pr-1 w-8">
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              onChange={toggleSelectAllVisible}
                              aria-label="Select all visible applications"
                              className="accent-indigo-950 rounded cursor-pointer"
                            />
                          </th>
                        )}
                        <th className="py-3 px-4 font-bold">Ref ID</th>
                        <th className="py-3 px-4 font-bold">Applicant</th>
                        <th className="py-3 px-4 font-bold">Role &amp; Track</th>
                        <th className="py-3 px-4 font-bold">City</th>
                        <th className="py-3 px-4 font-bold">Status</th>
                        <th className="py-3 px-4 font-bold">Submitted</th>
                        <th className="py-3 px-4 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.map(app => {
                        const meta = DESIGNATION_STATUS_META[app.status] || DESIGNATION_STATUS_META.pending;
                        return (
                          <tr key={app.id} className="hover:bg-slate-50/80 transition-colors">
                            {canEdit && (
                              <td className="py-3 pl-4 pr-1">
                                <input
                                  type="checkbox"
                                  checked={selectedIds.includes(app.id)}
                                  onChange={() => toggleRowSelection(app.id)}
                                  aria-label={`Select ${app.referenceCode}`}
                                  className="accent-indigo-950 rounded cursor-pointer"
                                />
                              </td>
                            )}
                          <td className="py-3 px-4 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleCopy(app.referenceCode, `ref-${app.id}`, 'Reference ID')}
                              className="inline-flex items-center gap-1 font-mono font-bold text-indigo-950 hover:text-indigo-700 cursor-pointer"
                              title="Click to copy reference ID"
                            >
                              <span>{app.referenceCode}</span>
                              {copiedKey === `ref-${app.id}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{app.fullName}</div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                              <span>{app.phone}</span>
                              {app.score !== null && app.score !== undefined && (
                                <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                  {app.score}/10
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{app.designation}</div>
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 mt-0.5">
                              {app.track === 'city' ? (
                                <>
                                  <MapPin className="w-3 h-3 text-indigo-500" /> City-Wise
                                </>
                              ) : (
                                <>
                                  <Briefcase className="w-3 h-3 text-amber-600" /> Core / Team
                                </>
                              )}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-medium whitespace-nowrap">{app.city}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${meta.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                            {new Date(app.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openReview(app)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Review</span>
                              </button>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteApplication(app)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Delete application"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                <span className="tabular-nums">
                  Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ROLE CATALOG MANAGER SUB-TAB */
        <div className="space-y-6">
          {/* Add New Role Form */}
          {canEdit && (
            <form
              onSubmit={handleAddRole}
              className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-800" />
                <h2 className="text-sm font-bold text-slate-900">Add Eligible Public Designation</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={newRoleTitle}
                  onChange={e => setNewRoleTitle(e.target.value)}
                  placeholder="Role title (e.g., Campus Ambassador Lead)"
                  className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
                <BrandedSelect
                  size="sm"
                  ariaLabel="New Role Track"
                  value={newRoleTrack}
                  onChange={val => setNewRoleTrack(val as DesignationTrack)}
                  options={[
                    { value: 'city', label: 'City-Wise Track', badge: 'City' },
                    { value: 'core', label: 'Core / Organizational Track', badge: 'Core' }
                  ]}
                />
                <button
                  type="submit"
                  disabled={addingRole}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{addingRole ? 'Adding...' : 'Add Role'}</span>
                </button>
              </div>
              <input
                type="text"
                value={newRoleDesc}
                onChange={e => setNewRoleDesc(e.target.value)}
                placeholder="Short role description shown to applicants (optional)"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
            </form>
          )}

          {/* Hard-Locked Restricted Roles Card */}
          <div className="bg-rose-50/60 rounded-2xl border border-rose-200 p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-rose-950">
                  Excluded Governance Roles (Server-Locked)
                </h3>
                <p className="text-xs text-rose-800/90 mt-0.5">
                  These 5 executive titles are permanently locked on both the frontend and backend API and cannot be opened for public applications.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(lockedRoles.length > 0
                ? lockedRoles.map(r => r.title)
                : [...RESTRICTED_DESIGNATION_TITLES]
              ).map(title => (
                <span
                  key={title}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-800 text-xs font-bold"
                >
                  <Lock className="w-3 h-3" />
                  <span>{title}</span>
                  <span className="text-[10px] font-semibold text-rose-600 uppercase tracking-wider ml-1">
                    Locked
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* Open / Configurable Roles List */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Configurable Designations ({openRoles.length})
              </h3>
              <span className="text-[11px] text-slate-500">
                Active roles appear instantly on <span className="font-mono">/apply</span>
              </span>
            </div>

            {loadingCatalog ? (
              <div className="p-6 space-y-2.5">
                {[1, 2, 3, 4].map(n => (
                  <div key={n} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {openRoles.map(role => (
                  <div
                    key={role.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{role.title}</span>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                            role.track === 'city'
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {role.track === 'city' ? 'City-Wise' : 'Core / Team'}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                            role.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {role.isActive ? 'Open' : 'Paused'}
                        </span>
                      </div>
                      {role.description && (
                        <p className="text-[11px] text-slate-500">{role.description}</p>
                      )}
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={togglingRoleId === role.id}
                          onClick={() => handleToggleRole(role)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                            role.isActive
                              ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {role.isActive ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRole(role)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete role"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* APPLICATION REVIEW DRAWER / MODAL */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex justify-end"
          onClick={() => setSelectedApp(null)}
        >
          <div
            className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 sm:px-6 py-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-indigo-950 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-lg">
                    {selectedApp.referenceCode}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${
                      DESIGNATION_STATUS_META[selectedApp.status].badgeClass
                    }`}
                  >
                    {DESIGNATION_STATUS_META[selectedApp.status].label}
                  </span>
                </div>
                <h2 className="text-lg font-serif font-bold text-slate-900 mt-1.5">
                  {selectedApp.fullName}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedApp.designation} • {selectedApp.track === 'city' ? 'City-Wise' : 'Core / Organizational'} • {selectedApp.city}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Close review drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="p-5 sm:p-6 space-y-6 flex-1 text-xs">
              {/* Contact & Quick Copy */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 rounded-2xl border border-slate-200 p-4">
                <div className="space-y-1">
                  <span className="text-slate-500 flex items-center gap-1 font-medium">
                    <Phone className="w-3.5 h-3.5" /> Phone / WhatsApp
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{selectedApp.phone}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(selectedApp.phone, 'drawer-phone', 'Phone number')}
                      className="text-indigo-700 hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'drawer-phone' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      Copy
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-slate-500 flex items-center gap-1 font-medium">
                    <Mail className="w-3.5 h-3.5" /> Email
                  </span>
                  <span className="font-bold text-slate-900 break-all block">{selectedApp.email}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-slate-500 font-medium block">Reference ID</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedApp.referenceCode, 'drawer-ref', 'Reference ID')}
                    className="inline-flex items-center gap-1 font-mono font-bold text-indigo-900 hover:underline cursor-pointer"
                  >
                    <span>{selectedApp.referenceCode}</span>
                    {copiedKey === 'drawer-ref' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <div className="space-y-1">
                  <span className="text-slate-500 font-medium block">Years of Experience</span>
                  <span className="font-bold text-slate-900">
                    {selectedApp.yearsExperience !== null && selectedApp.yearsExperience !== undefined
                      ? `${selectedApp.yearsExperience} year${selectedApp.yearsExperience === 1 ? '' : 's'}`
                      : 'Not specified'}
                  </span>
                </div>
                {selectedApp.socialProfile && (
                  <div className="sm:col-span-2 space-y-1 pt-2 border-t border-slate-200">
                    <span className="text-slate-500 font-medium flex items-center gap-1">
                      <Link2 className="w-3.5 h-3.5" /> LinkedIn / Portfolio / Social
                    </span>
                    {sanitizeExternalHref(selectedApp.socialProfile) ? (
                      <a
                        href={sanitizeExternalHref(selectedApp.socialProfile)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline break-all"
                      >
                        <span>{selectedApp.socialProfile}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="font-semibold text-slate-800">{selectedApp.socialProfile}</span>
                    )}
                  </div>
                )}
                <div className="sm:col-span-2 flex flex-wrap gap-2 pt-2 border-t border-slate-200">
                  <a
                    href={buildWhatsappHref(selectedApp.phone, selectedApp)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Applicant</span>
                  </a>
                  <a
                    href={`mailto:${encodeURIComponent(selectedApp.email)}?subject=${encodeURIComponent(
                      `NexGen Leadership Application — ${selectedApp.designation} (${selectedApp.referenceCode})`
                    )}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-semibold"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email Directly</span>
                  </a>
                </div>
              </div>

              {/* 4 Screening Answers */}
              <div className="space-y-4">
                <h3 className="text-sm font-serif font-bold text-slate-900">Screening Responses</h3>

                <div className="p-4 rounded-2xl border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-indigo-700" />
                    <span>1. Relevant Experience</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {selectedApp.experienceDetails}
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-indigo-700" />
                    <span>2. Why They Want This Designation</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {selectedApp.reasons}
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                    <span>3. Proposed Changes Within NexGen</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {selectedApp.proposedChanges}
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-700" />
                    <span>4. Team Leadership Plan</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {selectedApp.teamLeadershipPlan}
                  </p>
                </div>

                {selectedApp.additionalDetails && (
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-1.5">
                    <div className="font-bold text-slate-800 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      <span>Additional Details / Notes</span>
                    </div>
                    <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                      {selectedApp.additionalDetails}
                    </p>
                  </div>
                )}
              </div>

              {/* Admin Scoring, Quick Actions & Notes */}
              {canEdit && (
                <div className="p-4 sm:p-5 rounded-2xl border border-indigo-200 bg-indigo-50/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-indigo-950">Review Actions &amp; Private Notes</h3>
                    {selectedApp.reviewedBy && (
                      <span className="text-[11px] text-slate-500">
                        Last reviewed by <strong>{selectedApp.reviewedBy}</strong>
                      </span>
                    )}
                  </div>

                  {/* Quick Status Action Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={updatingApp}
                      onClick={() =>
                        handleUpdateApplication(
                          selectedApp.id,
                          { status: 'approved', adminNotes: draftNotes, score: draftScore === '' ? null : Number(draftScore) },
                          'Application approved!'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={updatingApp}
                      onClick={() =>
                        handleUpdateApplication(
                          selectedApp.id,
                          { status: 'shortlisted', adminNotes: draftNotes, score: draftScore === '' ? null : Number(draftScore) },
                          'Application shortlisted!'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      <BookmarkCheck className="w-3.5 h-3.5" /> Shortlist
                    </button>
                    <button
                      type="button"
                      disabled={updatingApp}
                      onClick={() =>
                        handleUpdateApplication(
                          selectedApp.id,
                          { status: 'under_review', adminNotes: draftNotes, score: draftScore === '' ? null : Number(draftScore) },
                          'Marked Under Review.'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Clock className="w-3.5 h-3.5" /> Under Review
                    </button>
                    <button
                      type="button"
                      disabled={updatingApp}
                      onClick={() =>
                        handleUpdateApplication(
                          selectedApp.id,
                          { status: 'rejected', adminNotes: draftNotes, score: draftScore === '' ? null : Number(draftScore) },
                          'Application rejected.'
                        )
                      }
                      className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>

                  {/* Score + Notes */}
                  <div className="space-y-3">
                    <div className="sm:w-44 space-y-1">
                      <label className="text-[11px] font-bold text-slate-700" htmlFor="review-score">
                        Reviewer Score (0–10)
                      </label>
                      <input
                        id="review-score"
                        type="number"
                        min={0}
                        max={10}
                        step="0.5"
                        value={draftScore}
                        onChange={e => setDraftScore(e.target.value)}
                        placeholder="Optional score"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700" htmlFor="review-notes">
                        Private Admin Notes (internal only)
                      </label>
                      <textarea
                        id="review-notes"
                        rows={3}
                        maxLength={4000}
                        value={draftNotes}
                        onChange={e => setDraftNotes(e.target.value)}
                        placeholder="Record interview notes, strengths, follow-up reminders..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs leading-relaxed"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={updatingApp}
                      onClick={() =>
                        handleUpdateApplication(
                          selectedApp.id,
                          {
                            adminNotes: draftNotes,
                            score: draftScore === '' ? null : Math.min(10, Math.max(0, Number(draftScore)))
                          },
                          'Notes and score saved.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Notes &amp; Score</span>
                    </button>
                  </div>

                  {/* Branded Status Update Email Sender */}
                  <div className="pt-3 border-t border-indigo-200/70 space-y-2">
                    <label className="text-[11px] font-bold text-indigo-950 block" htmlFor="notify-note">
                      Notify Applicant via Official Email ({DESIGNATION_STATUS_META[selectedApp.status].label})
                    </label>
                    <textarea
                      id="notify-note"
                      rows={2}
                      maxLength={1500}
                      value={notifyNote}
                      onChange={e => setNotifyNote(e.target.value)}
                      placeholder="Optional note or interview schedule details to include in the email..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs leading-relaxed"
                    />
                    <button
                      type="button"
                      disabled={sendingNotify}
                      onClick={() => handleNotifyApplicant(selectedApp)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{sendingNotify ? 'Sending Email...' : 'Send Status Email'}</span>
                    </button>
                  </div>
                </div>
              )}

              {!canEdit && (selectedApp.adminNotes || selectedApp.reviewedBy) && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-slate-700">
                    <AlertCircle className="w-3.5 h-3.5 text-slate-500" />
                    <span>Review Summary (Read-Only)</span>
                  </div>
                  {selectedApp.reviewedBy && (
                    <p className="text-[11px] text-slate-500">Reviewed by {selectedApp.reviewedBy}</p>
                  )}
                  {selectedApp.adminNotes && (
                    <p className="text-slate-700 whitespace-pre-wrap">{selectedApp.adminNotes}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
