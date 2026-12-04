import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Search,
  RefreshCw,
  Eye,
  Download,
  Filter,
  Calendar,
  User as UserIcon,
  X,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { ActivityLog } from '../../types.ts';
import { ActivityLogDetailModal } from './ActivityLogDetailModal.tsx';

interface ActivityFacetUser {
  userId: string;
  userName: string;
  userRole: string;
}

interface ActivityLogsApiResponse {
  logs: ActivityLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  facets?: {
    users?: ActivityFacetUser[];
    actions?: string[];
  };
}

function getActionBadgeClass(action: string): string {
  const upper = (action || '').toUpperCase();
  if (
    upper.includes('FAILED') ||
    upper.includes('BLOCKED') ||
    upper.includes('LOCKED') ||
    upper.includes('DELETED') ||
    upper.includes('REVOKE')
  ) {
    return 'text-rose-900 bg-rose-50 border border-rose-200';
  }
  if (
    upper.includes('ROLE') ||
    upper.includes('CREDENTIALS') ||
    upper.includes('TWO_FACTOR') ||
    upper.includes('CONFIG') ||
    upper.includes('SETTINGS') ||
    upper.includes('SENDER') ||
    upper.includes('MONGODB')
  ) {
    return 'text-amber-900 bg-amber-50 border border-amber-200';
  }
  if (upper.includes('EXPORTED') || upper.includes('APPROVED') || upper.includes('SETUP')) {
    return 'text-emerald-900 bg-emerald-50 border border-emerald-200';
  }
  return 'text-indigo-950 bg-indigo-50 border border-indigo-100';
}

export const AdminActivityLogs: React.FC = () => {
  const { addToast } = useApp();
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);

  // Server-side filter & pagination state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState('ALL');
  const [selectedAction, setSelectedAction] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);

  // Server response metadata & filter facets
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [userFacets, setUserFacets] = useState<ActivityFacetUser[]>([]);
  const [actionFacets, setActionFacets] = useState<string[]>([]);

  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      setPage(1);
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [searchInput]);

  const buildFilterQuery = useCallback(
    (includePagination: boolean) => {
      const params = new URLSearchParams();
      if (selectedUser && selectedUser !== 'ALL') params.set('user', selectedUser);
      if (selectedAction && selectedAction !== 'ALL') params.set('action', selectedAction);
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (includePagination) {
        params.set('includeMeta', 'true');
        params.set('page', String(page));
        params.set('limit', String(limit));
      }
      return params.toString();
    },
    [selectedUser, selectedAction, fromDate, toDate, debouncedSearch, page, limit]
  );

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildFilterQuery(true);
      const res = await authFetch(`/api/activity-logs?${qs}`);
      if (!res.ok) {
        throw new Error('Failed to load activity logs');
      }
      const data = (await res.json()) as ActivityLogsApiResponse | ActivityLog[];
      if (Array.isArray(data)) {
        setLogs(data);
        setTotal(data.length);
        setTotalPages(1);
      } else {
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        setTotal(Number(data.total || 0));
        setTotalPages(Math.max(1, Number(data.totalPages || 1)));
        if (Array.isArray(data.facets?.users)) {
          setUserFacets(data.facets.users);
        }
        if (Array.isArray(data.facets?.actions)) {
          setActionFacets(data.facets.actions);
        }
      }
    } catch {
      addToast('Error loading activity logs', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildFilterQuery, addToast]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const qs = buildFilterQuery(false);
      const url = qs ? `/api/activity-logs/export?${qs}` : '/api/activity-logs/export';
      const res = await authFetch(url);
      if (!res.ok) {
        throw new Error('CSV export failed');
      }
      const blob = await res.blob();
      const dateStamp = new Date().toISOString().slice(0, 10);
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = `nexgen-activity-logs-${dateStamp}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(downloadUrl);
      addToast('Audit logs exported to CSV.', 'success');
      fetchLogs();
    } catch {
      addToast('Failed to export activity logs CSV', 'error');
    } finally {
      setExporting(false);
    }
  };

  const hasActiveFilters =
    selectedUser !== 'ALL' ||
    selectedAction !== 'ALL' ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(searchInput.trim());

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setSelectedUser('ALL');
    setSelectedAction('ALL');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            System Activity &amp; Governance Audit Logs
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Persistent audit trail of authentication events, failed logins, user role updates, configuration changes, and operations. Click any row to inspect.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting || loading}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900 disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Logs</span>
          </button>
        </div>
      </div>

      {/* Server-Side Filter Controls */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Search Input */}
          <div className="relative lg:col-span-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search details, IP, entity..."
              aria-label="Search audit logs"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-indigo-300"
            />
          </div>

          {/* Filter by User */}
          <div className="relative">
            <UserIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={selectedUser}
              onChange={(e) => {
                setSelectedUser(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by user"
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 focus:ring-2 focus:ring-indigo-300"
            >
              <option value="ALL">All Users / Actors</option>
              {userFacets.map((u) => (
                <option key={`${u.userId}-${u.userName}`} value={u.userId}>
                  {u.userName} {u.userRole ? `(${u.userRole})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Filter by Action Type */}
          <div className="relative">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={selectedAction}
              onChange={(e) => {
                setSelectedAction(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by action type"
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 focus:ring-2 focus:ring-indigo-300"
            >
              <option value="ALL">All Action Types</option>
              {actionFacets.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>
          </div>

          {/* From Date */}
          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              aria-label="From date"
              title="From date (UTC)"
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-700 focus:ring-2 focus:ring-indigo-300"
            />
          </div>

          {/* To Date */}
          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label="To date"
              title="To date (UTC)"
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-700 focus:ring-2 focus:ring-indigo-300"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              Matching entries: <strong className="text-slate-800">{total}</strong>
              {logs.length > 0 ? ` (showing ${logs.length} on page ${page} of ${totalPages})` : ''}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer transition-colors"
              >
                <X className="w-3 h-3" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="audit-page-size" className="text-[11px] text-slate-500">
              Rows per page:
            </label>
            <select
              id="audit-page-size"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white text-slate-700"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
            </select>
          </div>
        </div>
      </div>

      {/* Audit Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Timestamp</th>
                <th className="py-3 px-4 font-semibold">Actor / Staff</th>
                <th className="py-3 px-4 font-semibold">Action</th>
                <th className="py-3 px-4 font-semibold">Target Entity</th>
                <th className="py-3 px-4 font-semibold">IP Address</th>
                <th className="py-3 px-4 font-semibold">Details</th>
                <th className="py-3 px-4 font-semibold text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading audit trail...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    No activity logs match the selected filters.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => setSelectedLog(l)}
                    className="hover:bg-indigo-50/50 transition-colors cursor-pointer group"
                  >
                    <td className="py-3.5 px-4 text-slate-400 font-mono text-[11px] whitespace-nowrap align-top">
                      {new Date(l.timestamp).toLocaleString()}
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <span className="font-semibold text-slate-900 block">{l.userName}</span>
                      {l.userRole && (
                        <span className="text-[10px] font-mono text-slate-400">{l.userRole}</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <span className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded ${getActionBadgeClass(l.action)}`}>
                        {l.action}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 font-medium text-slate-700 align-top whitespace-nowrap">
                      <span className="capitalize">{l.entityType || 'System'}</span>
                      {l.entityId && (
                        <span className="block font-mono text-[10px] text-slate-400">
                          {l.entityId}
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500 align-top whitespace-nowrap">
                      {l.ipAddress || '—'}
                    </td>

                    <td className="py-3.5 px-4 text-slate-600 min-w-[220px] max-w-md align-top">
                      <p className="line-clamp-2 break-words leading-relaxed">
                        {l.details || '—'}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-right align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLog(l);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 group-hover:bg-indigo-950 text-slate-700 group-hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total logs)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full Untruncated Activity Log Modal */}
      <ActivityLogDetailModal log={selectedLog} onClose={() => setSelectedLog(null)} />
    </div>
  );
};
