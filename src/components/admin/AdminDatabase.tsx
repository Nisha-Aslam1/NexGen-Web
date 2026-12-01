import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Database,
  Server,
  CheckCircle2,
  RefreshCw,
  Zap,
  Activity,
  ShieldCheck,
  HardDrive,
  Cpu,
  Layers,
  AlertCircle,
  Trash2,
  Search,
  Plus,
  Edit3,
  Eye,
  Download,
  Upload,
  RotateCcw,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderArchive,
  Wrench,
  Scissors,
  ArrowDownToLine,
  X,
  FileJson,
  FileSpreadsheet,
  Lock,
  AlertTriangle,
  Image as ImageIcon
} from 'lucide-react';

type StudioTab = 'explorer' | 'connection' | 'backups' | 'maintenance';

interface CollectionOverviewItem {
  key: string;
  mongoName: string;
  label: string;
  category: string;
  kind: 'array' | 'singleton' | 'media';
  count: number;
  protectedClear?: boolean;
  lastUpdated?: string | null;
}

interface DatabaseStatus {
  connected: boolean;
  configured: boolean;
  uriRedacted: string;
  dbName: string;
  pingMs: number | null;
  collections: string[];
  lastPing: string | null;
  error: string | null;
  serverUptimeSeconds: number;
  timestamp: string;
  mediaCount?: number;
  diskStats?: {
    persistentDbBytes: number;
    persistentDbUpdatedAt: string | null;
    backupsCount: number;
    totalRecords: number;
  };
  collectionsOverview?: CollectionOverviewItem[];
}

interface SnapshotItem {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  totalRecords?: number;
}

interface DiagnosticsReport {
  mongoDiagnostics: {
    connected: boolean;
    dbStats?: {
      dataSizeBytes: number;
      storageSizeBytes: number;
      indexSizeBytes: number;
      objects: number;
      collections: number;
    };
    collections: Array<{
      name: string;
      count: number;
      indexes: Array<{ name: string; key: Record<string, any>; unique?: boolean }>;
    }>;
  };
  integrity: {
    healthy: boolean;
    totalCollectionsChecked: number;
    totalDocumentsChecked: number;
    issues: Array<{ collection: string; issue: string; count: number; repaired: boolean }>;
  };
}

function formatBytes(bytes?: number | null): string {
  const b = Number(bytes || 0);
  if (b <= 0) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function extractRowSummary(collectionKey: string, doc: Record<string, any>) {
  const primaryId = String(doc.id || doc.filename || collectionKey);
  const secondaryRef =
    doc.referenceCode ||
    doc.membershipNumber ||
    doc.invoiceNumber ||
    doc.letterNumber ||
    doc.registrationCode ||
    doc.username ||
    '';

  const title =
    doc.fullName ||
    doc.name ||
    doc.donorName ||
    doc.title ||
    doc.subject ||
    doc.senderName ||
    doc.organizationName ||
    doc.merchantAccountTitle ||
    doc.filename ||
    doc.question ||
    doc.action ||
    doc.to ||
    doc.email ||
    primaryId;

  const detailParts: string[] = [];
  if (doc.email && doc.email !== title) detailParts.push(String(doc.email));
  if (doc.phone) detailParts.push(String(doc.phone));
  if (doc.amountPkr !== undefined) detailParts.push(`PKR ${Number(doc.amountPkr).toLocaleString()}`);
  else if (doc.parsedAmountPkr !== undefined) detailParts.push(`PKR ${Number(doc.parsedAmountPkr).toLocaleString()}`);
  if (doc.membershipTier) detailParts.push(String(doc.membershipTier));
  if (doc.channel) detailParts.push(String(doc.channel));
  if (doc.category) detailParts.push(String(doc.category));
  if (doc.role) detailParts.push(String(doc.role));
  if (collectionKey === 'media') {
    detailParts.push(`${doc.mimeType || 'image'} · ${formatBytes(doc.size)} · ${doc.source || 'storage'}`);
  }
  if (doc.details && typeof doc.details === 'string') {
    detailParts.push(doc.details);
  }

  const statusText =
    doc.status ||
    doc.matchedStatus ||
    doc.paymentStatus ||
    (typeof doc.isActive === 'boolean' ? (doc.isActive ? 'Active' : 'Inactive') : '') ||
    '';

  const timestamp =
    doc.updatedAt ||
    doc.createdAt ||
    doc.sentAt ||
    doc.issuedAt ||
    doc.receivedAt ||
    doc.uploadedAt ||
    doc.timestamp ||
    '';

  return {
    primaryId,
    secondaryRef: secondaryRef ? String(secondaryRef) : '',
    title: String(title || primaryId),
    detail: detailParts.slice(0, 3).join(' · ') || '—',
    statusText: statusText ? String(statusText) : '',
    timestamp: timestamp ? String(timestamp) : ''
  };
}

function getStarterDocumentTemplate(collectionKey: string): Record<string, any> {
  const now = new Date().toISOString();
  switch (collectionKey) {
    case 'faqs':
      return { question: 'New FAQ Question', answer: 'Provide answer here...', category: 'General', order: 1, isPublished: true, createdAt: now };
    case 'programs':
      return { title: 'New Program Title', category: 'Youth Leadership', summary: 'Short program summary', description: 'Detailed description', status: 'Active', location: 'National', createdAt: now };
    case 'news':
      return { title: 'New Announcement', category: 'Council News', excerpt: 'Summary excerpt', content: 'Full article text', author: 'Editorial Desk', publishedAt: now, isPublished: true };
    case 'events':
      return { title: 'Upcoming Event', date: now.slice(0, 10), time: '10:00 AM', location: 'Islamabad', category: 'Summit', description: 'Event description', status: 'Upcoming' };
    case 'contacts':
      return { name: 'Contact Name', email: 'contact@example.com', subject: 'Inquiry Subject', message: 'Inquiry details', status: 'unread', createdAt: now };
    default:
      return { title: 'New Record', status: 'active', notes: '', createdAt: now };
  }
}

export const AdminDatabase: React.FC = () => {
  const { addToast } = useApp();

  const [activeTab, setActiveTab] = useState<StudioTab>('explorer');
  const [status, setStatus] = useState<DatabaseStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);

  // Connection state
  const [testUri, setTestUri] = useState('mongodb://127.0.0.1:27017/nexgen_council');
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; pingMs?: number } | null>(null);

  // Explorer state
  const [colSearch, setColSearch] = useState('');
  const [colCategory, setColCategory] = useState<string>('All');
  const [selectedCol, setSelectedCol] = useState<string>('membershipApplications');
  const [records, setRecords] = useState<any[]>([]);
  const [recordsTotal, setRecordsTotal] = useState(0);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsLimit, setRecordsLimit] = useState(25);
  const [recordsSearch, setRecordsSearch] = useState('');
  const [recordsSortDir, setRecordsSortDir] = useState<'desc' | 'asc'>('desc');
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Document modal (Inspect / Edit / Insert)
  const [docModalMode, setDocModalMode] = useState<'view' | 'edit' | 'create' | null>(null);
  const [activeDoc, setActiveDoc] = useState<Record<string, any> | null>(null);
  const [jsonEditorText, setJsonEditorText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Delete / Clear confirmations
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [deletingRecords, setDeletingRecords] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmInput, setClearConfirmInput] = useState('');
  const [clearingCollection, setClearingCollection] = useState(false);

  // Backups & Restore state
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('manual');
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [restoreConfirmSnapshot, setRestoreConfirmSnapshot] = useState<string | null>(null);
  const [restoringSnapshot, setRestoringSnapshot] = useState(false);
  const [exportingFull, setExportingFull] = useState(false);

  // JSON Import state
  const [importPayload, setImportPayload] = useState<any | null>(null);
  const [importFilename, setImportFilename] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importSelectedCols, setImportSelectedCols] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  // Maintenance & Diagnostics state
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);
  const [rebuildingIndexes, setRebuildingIndexes] = useState(false);
  const [runningIntegrity, setRunningIntegrity] = useState(false);
  const [pruneCollection, setPruneCollection] = useState<'activityLogs' | 'emailLogs' | 'paymentAlerts'>('activityLogs');
  const [pruneKeepCount, setPruneKeepCount] = useState(100);
  const [pruningLogs, setPruningLogs] = useState(false);
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [purging, setPurging] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await authFetch('/api/system/database-status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const fetchRecords = useCallback(async () => {
    setLoadingRecords(true);
    try {
      const params = new URLSearchParams({
        search: recordsSearch,
        page: String(recordsPage),
        limit: String(recordsLimit),
        sortDir: recordsSortDir
      });
      const res = await authFetch(`/api/system/database/collections/${encodeURIComponent(selectedCol)}?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setRecords(Array.isArray(data.items) ? data.items : []);
        setRecordsTotal(Number(data.total || 0));
      } else {
        const err = await res.json().catch(() => ({}));
        addToast(err.error || 'Failed to load collection records', 'error');
      }
    } catch (err: any) {
      addToast(err.message || 'Could not query collection', 'error');
    } finally {
      setLoadingRecords(false);
    }
  }, [selectedCol, recordsSearch, recordsPage, recordsLimit, recordsSortDir, addToast]);

  const fetchSnapshots = useCallback(async () => {
    setLoadingSnapshots(true);
    try {
      const res = await authFetch('/api/system/database/snapshots');
      if (res.ok) {
        const data = await res.json();
        setSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingSnapshots(false);
    }
  }, []);

  const fetchDiagnostics = useCallback(async () => {
    setLoadingDiagnostics(true);
    try {
      const res = await authFetch('/api/system/database/diagnostics');
      if (res.ok) {
        const data = await res.json();
        setDiagnostics(data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingDiagnostics(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 10000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  useEffect(() => {
    if (activeTab === 'explorer') {
      fetchRecords();
    } else if (activeTab === 'backups') {
      fetchSnapshots();
    } else if (activeTab === 'maintenance') {
      fetchDiagnostics();
    }
  }, [activeTab, fetchRecords, fetchSnapshots, fetchDiagnostics]);

  useEffect(() => {
    setSelectedIds([]);
    setRecordsPage(1);
  }, [selectedCol]);

  const allCollectionsList: CollectionOverviewItem[] = useMemo(() => {
    const base = status?.collectionsOverview || [];
    const withMedia: CollectionOverviewItem[] = [
      ...base,
      {
        key: 'media',
        mongoName: 'media',
        label: 'Uploaded Media Assets',
        category: 'Content & CMS',
        kind: 'media',
        count: status?.mediaCount ?? 0,
        protectedClear: true
      }
    ];
    return withMedia;
  }, [status]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    allCollectionsList.forEach(c => set.add(c.category));
    return Array.from(set);
  }, [allCollectionsList]);

  const filteredCollections = useMemo(() => {
    const q = colSearch.trim().toLowerCase();
    return allCollectionsList.filter(c => {
      if (colCategory !== 'All' && c.category !== colCategory) return false;
      if (!q) return true;
      return (
        c.label.toLowerCase().includes(q) ||
        c.key.toLowerCase().includes(q) ||
        c.mongoName.toLowerCase().includes(q)
      );
    });
  }, [allCollectionsList, colSearch, colCategory]);

  const activeColMeta = useMemo(
    () => allCollectionsList.find(c => c.key === selectedCol) || null,
    [allCollectionsList, selectedCol]
  );

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await authFetch('/api/system/database-sync', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        addToast('All collections synchronized to MongoDB.', 'success');
        fetchStatus();
      } else {
        addToast(data.error || 'Sync failed', 'error');
      }
    } catch (err: any) {
      addToast(err.message || 'Error triggering sync', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handlePullFromMongo = async () => {
    setPulling(true);
    try {
      const res = await authFetch('/api/system/database-pull', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        addToast(data.message || 'Pulled latest collections from MongoDB.', 'success');
        await fetchStatus();
        if (activeTab === 'explorer') fetchRecords();
      } else {
        addToast(data.message || 'Pull failed', 'error');
      }
    } catch (err: any) {
      addToast(err.message || 'Failed to pull from MongoDB', 'error');
    } finally {
      setPulling(false);
    }
  };

  const handleTestConnection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!testUri.trim()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await authFetch('/api/system/database-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri: testUri.trim() })
      });
      const data = await res.json();
      setTestResult(data);
      if (data.success) {
        addToast(`MongoDB ping verified (${data.pingMs || 1}ms)`, 'success');
      } else {
        addToast(data.message || 'Connection test failed', 'error');
      }
    } catch (err: any) {
      setTestResult({ success: false, message: err.message || 'Network request failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleConnectLive = async () => {
    if (!testUri.trim()) {
      addToast('Please enter a MongoDB connection URI', 'error');
      return;
    }
    setConnecting(true);
    try {
      const res = await authFetch('/api/system/database-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri: testUri.trim() })
      });
      const data = await res.json();
      setTestResult(data);
      if (data.success) {
        addToast(data.message || 'Connected to MongoDB!', 'success');
        fetchStatus();
        if (activeTab === 'explorer') fetchRecords();
      } else {
        addToast(data.message || 'Failed to connect to MongoDB', 'error');
      }
    } catch (err: any) {
      addToast(err.message || 'Connection request failed', 'error');
    } finally {
      setConnecting(false);
    }
  };

  const openDocumentModal = (mode: 'view' | 'edit' | 'create', doc?: Record<string, any>) => {
    setDocModalMode(mode);
    setJsonError(null);
    if (mode === 'create') {
      const starter = getStarterDocumentTemplate(selectedCol);
      setActiveDoc(starter);
      setJsonEditorText(JSON.stringify(starter, null, 2));
    } else if (doc) {
      setActiveDoc(doc);
      setJsonEditorText(JSON.stringify(doc, null, 2));
    }
  };

  const handleSaveDocument = async () => {
    let parsed: any;
    try {
      parsed = JSON.parse(jsonEditorText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setJsonError('Document must be a valid JSON object ({ ... }).');
        return;
      }
    } catch (err: any) {
      setJsonError(`Invalid JSON syntax: ${err.message}`);
      return;
    }

    setSavingDoc(true);
    setJsonError(null);
    try {
      if (docModalMode === 'create') {
        const res = await authFetch(`/api/system/database/collections/${encodeURIComponent(selectedCol)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ document: parsed })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Insert failed');
        addToast(`Inserted new document (${data.item?.id})`, 'success');
      } else if (docModalMode === 'edit' && activeDoc) {
        const targetId = String(activeDoc.id || selectedCol);
        const res = await authFetch(
          `/api/system/database/collections/${encodeURIComponent(selectedCol)}/${encodeURIComponent(targetId)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ document: parsed })
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Update failed');
        addToast(`Updated document ${targetId}`, 'success');
      }
      setDocModalMode(null);
      setActiveDoc(null);
      fetchRecords();
      fetchStatus();
    } catch (err: any) {
      setJsonError(err.message || 'Could not save document');
    } finally {
      setSavingDoc(false);
    }
  };

  const handleConfirmDeleteRecords = async () => {
    if (!deleteTargetIds || deleteTargetIds.length === 0) return;
    setDeletingRecords(true);
    try {
      if (deleteTargetIds.length === 1) {
        const res = await authFetch(
          `/api/system/database/collections/${encodeURIComponent(selectedCol)}/${encodeURIComponent(deleteTargetIds[0])}`,
          { method: 'DELETE' }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Delete failed');
        addToast('Document deleted successfully.', 'success');
      } else {
        const res = await authFetch(
          `/api/system/database/collections/${encodeURIComponent(selectedCol)}/bulk-delete`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: deleteTargetIds })
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Bulk delete failed');
        addToast(`Deleted ${data.deletedCount} documents.`, 'success');
      }
      setSelectedIds(prev => prev.filter(id => !deleteTargetIds.includes(id)));
      setDeleteTargetIds(null);
      fetchRecords();
      fetchStatus();
    } catch (err: any) {
      addToast(err.message || 'Delete failed', 'error');
    } finally {
      setDeletingRecords(false);
    }
  };

  const handleEmptyCollection = async () => {
    if (clearConfirmInput.trim() !== selectedCol) {
      addToast(`Type "${selectedCol}" exactly to confirm.`, 'error');
      return;
    }
    setClearingCollection(true);
    try {
      const res = await authFetch(`/api/system/database/collections/${encodeURIComponent(selectedCol)}/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmName: clearConfirmInput.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clear collection');
      addToast(`Cleared ${data.clearedCount} documents from ${selectedCol}.`, 'success');
      setClearModalOpen(false);
      setClearConfirmInput('');
      fetchRecords();
      fetchStatus();
    } catch (err: any) {
      addToast(err.message || 'Could not clear collection', 'error');
    } finally {
      setClearingCollection(false);
    }
  };

  const handleDownloadCollectionJson = async () => {
    if (selectedCol === 'media') {
      const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexgen-media-index-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    try {
      const res = await authFetch(`/api/system/database/export?collections=${encodeURIComponent(selectedCol)}`);
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexgen-${selectedCol}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast(`Exported ${selectedCol} as JSON`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Export failed', 'error');
    }
  };

  const handleDownloadCollectionCsv = () => {
    if (records.length === 0) {
      addToast('No records to export as CSV', 'error');
      return;
    }
    const keysSet = new Set<string>();
    records.forEach(r => Object.keys(r || {}).forEach(k => keysSet.add(k)));
    const headers = Array.from(keysSet);
    const escapeCsv = (val: any) => {
      if (val === null || val === undefined) return '';
      const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...records.map(r => headers.map(h => escapeCsv(r?.[h])).join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexgen-${selectedCol}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast(`Exported ${records.length} rows to CSV`, 'success');
  };

  const handleDownloadFullExport = async () => {
    setExportingFull(true);
    try {
      const res = await authFetch('/api/system/database/export');
      if (!res.ok) throw new Error('Backup download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexgen-full-database-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast('Full sanitized database backup downloaded.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Failed to export database', 'error');
    } finally {
      setExportingFull(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnapshot(true);
    try {
      const res = await authFetch('/api/system/database/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: snapshotLabel.trim() || 'manual' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Snapshot creation failed');
      addToast(`Created snapshot ${data.snapshot.filename}`, 'success');
      fetchSnapshots();
      fetchStatus();
    } catch (err: any) {
      addToast(err.message || 'Failed to create snapshot', 'error');
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleDownloadSnapshot = async (filename: string) => {
    try {
      const res = await authFetch(`/api/system/database/snapshots/${encodeURIComponent(filename)}/download`);
      if (!res.ok) throw new Error('Snapshot download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      addToast(err.message || 'Failed to download snapshot', 'error');
    }
  };

  const handleRestoreSnapshot = async () => {
    if (!restoreConfirmSnapshot) return;
    setRestoringSnapshot(true);
    try {
      const res = await authFetch(
        `/api/system/database/snapshots/${encodeURIComponent(restoreConfirmSnapshot)}/restore`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Restore failed');
      addToast(`Database restored (${data.restoredRecords} records). Safety backup saved automatically.`, 'success');
      setRestoreConfirmSnapshot(null);
      fetchSnapshots();
      fetchStatus();
      fetchRecords();
    } catch (err: any) {
      addToast(err.message || 'Failed to restore snapshot', 'error');
    } finally {
      setRestoringSnapshot(false);
    }
  };

  const handleDeleteSnapshot = async (filename: string) => {
    try {
      const res = await authFetch(`/api/system/database/snapshots/${encodeURIComponent(filename)}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Could not delete snapshot');
      addToast(`Removed snapshot ${filename}`, 'success');
      fetchSnapshots();
      fetchStatus();
    } catch (err: any) {
      addToast(err.message || 'Delete failed', 'error');
    }
  };

  const handleImportFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const source = parsed?.collections && typeof parsed.collections === 'object' ? parsed.collections : parsed;
        const keys = Object.keys(source || {}).filter(k =>
          allCollectionsList.some(c => c.key === k)
        );
        if (keys.length === 0) {
          addToast('No valid NexGen database collections detected in JSON file.', 'error');
          setImportPayload(null);
          return;
        }
        setImportPayload(parsed);
        setImportSelectedCols(keys);
      } catch {
        addToast('Invalid JSON file selected.', 'error');
        setImportPayload(null);
      }
    };
    reader.readAsText(file);
  };

  const handleRunImport = async () => {
    if (!importPayload || importSelectedCols.length === 0) return;
    setImporting(true);
    try {
      const res = await authFetch('/api/system/database/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: importPayload,
          mode: importMode,
          collections: importSelectedCols
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      addToast(
        `Imported ${data.totalRecordsImported} records across ${data.importedCollections.length} collections.`,
        'success'
      );
      setImportPayload(null);
      setImportFilename('');
      setImportSelectedCols([]);
      fetchStatus();
      fetchSnapshots();
      fetchRecords();
    } catch (err: any) {
      addToast(err.message || 'Backup import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleRebuildIndexes = async () => {
    setRebuildingIndexes(true);
    try {
      const res = await authFetch('/api/system/database/rebuild-indexes', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Index rebuild failed');
      addToast(`Verified ${data.indexCount} indexes across ${data.collectionsIndexed} MongoDB collections.`, 'success');
      fetchDiagnostics();
    } catch (err: any) {
      addToast(err.message || 'Index rebuild failed', 'error');
    } finally {
      setRebuildingIndexes(false);
    }
  };

  const handleIntegrityCheck = async (repair: boolean) => {
    setRunningIntegrity(true);
    try {
      const res = await authFetch('/api/system/database/integrity-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repair })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Integrity check failed');
      addToast(
        data.report.healthy
          ? `All ${data.report.totalDocumentsChecked} documents passed integrity checks.`
          : repair
          ? 'Schema issues repaired automatically.'
          : `Detected ${data.report.issues.length} schema issue group(s).`,
        data.report.healthy || repair ? 'success' : 'info'
      );
      fetchDiagnostics();
    } catch (err: any) {
      addToast(err.message || 'Check failed', 'error');
    } finally {
      setRunningIntegrity(false);
    }
  };

  const handlePruneLogs = async () => {
    setPruningLogs(true);
    try {
      const res = await authFetch('/api/system/database/prune-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: pruneCollection, keepLatest: pruneKeepCount })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Log pruning failed');
      addToast(`Pruned ${data.removedCount} older records from ${pruneCollection}.`, 'success');
      fetchStatus();
      fetchDiagnostics();
      if (selectedCol === pruneCollection) fetchRecords();
    } catch (err: any) {
      addToast(err.message || 'Pruning failed', 'error');
    } finally {
      setPruningLogs(false);
    }
  };

  const handlePurgeMockData = async () => {
    setPurging(true);
    try {
      const res = await authFetch('/api/system/database-purge-mock', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        addToast(data.message || 'Demo content purged permanently.', 'success');
        setShowPurgeConfirm(false);
        fetchStatus();
        fetchRecords();
      } else {
        addToast(data.message || 'Purge failed', 'error');
      }
    } catch (err: any) {
      addToast(err.message || 'Failed to purge mock data', 'error');
    } finally {
      setPurging(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(recordsTotal / recordsLimit));
  const isAllPageSelected =
    records.length > 0 &&
    records.every(r => selectedIds.includes(String(r.id || r.filename)));

  const toggleSelectAllPage = () => {
    if (isAllPageSelected) {
      const pageIds = new Set(records.map(r => String(r.id || r.filename)));
      setSelectedIds(prev => prev.filter(id => !pageIds.has(id)));
    } else {
      const next = new Set(selectedIds);
      records.forEach(r => next.add(String(r.id || r.filename)));
      setSelectedIds(Array.from(next));
    }
  };

  const toggleRowId = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Studio Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Database className="w-6 h-6 text-blue-600" />
            Database Management Studio
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Live collection explorer, document editor, server snapshots, backup restore, and MongoDB administration
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              fetchStatus();
              if (activeTab === 'explorer') fetchRecords();
              if (activeTab === 'backups') fetchSnapshots();
              if (activeTab === 'maintenance') fetchDiagnostics();
            }}
            disabled={loadingStatus}
            className="flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin text-blue-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadFullExport}
            disabled={exportingFull}
            className="flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>{exportingFull ? 'Exporting...' : 'Export Backup'}</span>
          </button>

          {status?.connected && (
            <button
              type="button"
              onClick={handlePullFromMongo}
              disabled={pulling}
              className="flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              <ArrowDownToLine className={`w-3.5 h-3.5 text-indigo-600 ${pulling ? 'animate-bounce' : ''}`} />
              <span>{pulling ? 'Pulling...' : 'Pull from MongoDB'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            <Zap className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync to MongoDB'}</span>
          </button>
        </div>
      </div>

      {/* Live Telemetry Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Database Engine</span>
            <HardDrive className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-lg font-bold text-slate-900">
            {status?.connected ? 'MongoDB Live' : 'Local Persistent Engine'}
          </div>
          <div className="text-xs text-slate-500 truncate tabular-nums">
            {status?.connected
              ? `DB: ${status.dbName}`
              : 'Synced disk snapshot ready'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Latency &amp; Uptime</span>
            <Activity className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {status?.pingMs !== null && status?.pingMs !== undefined ? `${status.pingMs} ms` : '< 1 ms'}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            Uptime: {status ? formatUptime(status.serverUptimeSeconds) : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Records</span>
            <Layers className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {(status?.diskStats?.totalRecords ?? 0).toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {allCollectionsList.length} Collections · {status?.mediaCount ?? 0} Media Files
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Storage &amp; Backups</span>
            <Cpu className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-lg font-bold text-slate-900 tabular-nums">
            {formatBytes(status?.diskStats?.persistentDbBytes)}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {status?.diskStats?.backupsCount ?? 0} Server Snapshots
          </div>
        </div>
      </div>

      {/* Studio Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
        {(
          [
            { id: 'explorer', label: 'Collection Explorer', icon: Database },
            { id: 'connection', label: 'MongoDB Connection', icon: Server },
            { id: 'backups', label: 'Backups & Restore', icon: FolderArchive },
            { id: 'maintenance', label: 'Indexes & Maintenance', icon: Wrench }
          ] as const
        ).map(tab => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-blue-600' : 'text-slate-500'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =========================================================
          TAB 1: COMPLETE COLLECTION EXPLORER & DOCUMENT EDITOR
         ========================================================= */}
      {activeTab === 'explorer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Collection Navigator */}
          <div className="lg:col-span-4 xl:col-span-3 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Collections</h2>
              <span className="text-xs text-slate-500 tabular-nums">{filteredCollections.length} total</span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={colSearch}
                onChange={e => setColSearch(e.target.value)}
                placeholder="Filter collections..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <select
              value={colCategory}
              onChange={e => setColCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat === 'All' ? 'All Categories' : cat}</option>
              ))}
            </select>

            <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100 pr-1">
              {filteredCollections.map(col => {
                const isSelected = selectedCol === col.key;
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => setSelectedCol(col.key)}
                    className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors flex items-center justify-between gap-2 cursor-pointer my-0.5 ${
                      isSelected
                        ? 'bg-blue-50 text-blue-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs truncate">{col.label}</div>
                      <div className="text-[11px] text-slate-400 font-mono truncate">{col.key}</div>
                    </div>
                    <span className={`text-xs font-semibold tabular-nums flex-shrink-0 ${isSelected ? 'text-blue-700' : 'text-slate-500'}`}>
                      {col.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Data Workspace */}
          <div className="lg:col-span-8 xl:col-span-9 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {/* Collection Workspace Header */}
            <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    {activeColMeta?.label || selectedCol}
                  </h2>
                  {activeColMeta?.protectedClear && (
                    <span title="Protected collection" className="inline-flex items-center">
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-mono text-slate-600">{activeColMeta?.mongoName || selectedCol}</span>
                  <span aria-hidden="true">·</span>
                  <span>{recordsTotal.toLocaleString()} document{recordsTotal === 1 ? '' : 's'}</span>
                  {activeColMeta?.lastUpdated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Updated {formatDateShort(activeColMeta.lastUpdated)}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeColMeta?.kind === 'array' && selectedCol !== 'users' && (
                  <button
                    type="button"
                    onClick={() => openDocumentModal('create')}
                    className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Insert Document</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadCollectionJson}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-slate-600" />
                  <span>JSON</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCollectionCsv}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                  <span>CSV</span>
                </button>

                {activeColMeta?.kind === 'array' && !activeColMeta.protectedClear && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearConfirmInput('');
                      setClearModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Empty</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search, Sort & Bulk Toolbar */}
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={recordsSearch}
                    onChange={e => {
                      setRecordsSearch(e.target.value);
                      setRecordsPage(1);
                    }}
                    placeholder={`Search inside ${activeColMeta?.label || selectedCol}...`}
                    className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDeleteTargetIds(selectedIds)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedIds.length})</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={recordsSortDir}
                  onChange={e => setRecordsSortDir(e.target.value === 'asc' ? 'asc' : 'desc')}
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-700 font-medium"
                >
                  <option value="desc">Newest First</option>
                  <option value="asc">Oldest First</option>
                </select>

                <select
                  value={recordsLimit}
                  onChange={e => {
                    setRecordsLimit(Number(e.target.value));
                    setRecordsPage(1);
                  }}
                  className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-700 font-medium tabular-nums"
                >
                  <option value={15}>15 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
              </div>
            </div>

            {/* Records Table */}
            <div className="overflow-x-auto">
              {loadingRecords ? (
                <div className="p-12 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
                  <span>Loading documents...</span>
                </div>
              ) : records.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500">
                  No documents found in this collection.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      {(activeColMeta?.kind === 'array' || activeColMeta?.kind === 'media') && (
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={isAllPageSelected}
                            onChange={toggleSelectAllPage}
                            className="rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="py-3 px-4">ID / Reference</th>
                      <th className="py-3 px-4">Primary Record</th>
                      <th className="py-3 px-4">Status &amp; Timestamp</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {records.map(doc => {
                      const summary = extractRowSummary(selectedCol, doc);
                      const rowId = String(doc.id || doc.filename || selectedCol);
                      const isChecked = selectedIds.includes(rowId);
                      return (
                        <tr key={rowId} className="hover:bg-slate-50/70 transition-colors">
                          {(activeColMeta?.kind === 'array' || activeColMeta?.kind === 'media') && (
                            <td className="py-3 px-4 align-top">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleRowId(rowId)}
                                className="rounded border-slate-300 text-blue-600 cursor-pointer mt-0.5"
                              />
                            </td>
                          )}
                          <td className="py-3 px-4 align-top max-w-[200px]">
                            <div className="font-mono text-slate-900 font-medium truncate" title={summary.primaryId}>
                              {summary.primaryId}
                            </div>
                            {summary.secondaryRef && (
                              <div className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                                {summary.secondaryRef}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top max-w-[360px]">
                            <div className="font-semibold text-slate-900 truncate" title={summary.title}>
                              {summary.title}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate mt-0.5" title={summary.detail}>
                              {summary.detail}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top">
                            <div className="text-slate-700 font-medium">
                              {summary.statusText || 'Stored'}
                            </div>
                            <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                              {formatDateShort(summary.timestamp)}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openDocumentModal('view', doc)}
                                className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                title="Inspect JSON"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {selectedCol !== 'media' && (
                                <button
                                  type="button"
                                  onClick={() => openDocumentModal('edit', doc)}
                                  className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                  title="Edit Document JSON"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                              {activeColMeta?.kind !== 'singleton' && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTargetIds([rowId])}
                                  className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Delete Document"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pagination Footer */}
            {recordsTotal > 0 && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                <span>
                  Showing {(recordsPage - 1) * recordsLimit + 1}–{Math.min(recordsPage * recordsLimit, recordsTotal)} of{' '}
                  {recordsTotal.toLocaleString()}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRecordsPage(p => Math.max(1, p - 1))}
                    disabled={recordsPage <= 1}
                    className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="font-semibold text-slate-700">
                    Page {recordsPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecordsPage(p => Math.min(totalPages, p + 1))}
                    disabled={recordsPage >= totalPages}
                    className="flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 2: MONGODB CONNECTION & BI-DIRECTIONAL SYNC
         ========================================================= */}
      {activeTab === 'connection' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Active Connection & URI Switcher */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">MongoDB Connection Manager</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Test latency or switch the active MongoDB database server live
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Current Status</span>
                <span className={`font-semibold ${status?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {status?.connected ? 'Connected' : 'Local Engine Fallback'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Active Database</span>
                <span className="font-mono font-semibold text-slate-900">{status?.dbName || 'nexgen_council'}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 font-medium flex-shrink-0">Connection URI</span>
                <span className="font-mono text-slate-700 truncate">{status?.uriRedacted || '—'}</span>
              </div>
            </div>

            <form onSubmit={handleTestConnection} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target MongoDB Connection URI
                </label>
                <input
                  type="text"
                  value={testUri}
                  onChange={e => setTestUri(e.target.value)}
                  placeholder="mongodb+srv://user:pass@cluster.mongodb.net/nexgen_council"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleTestConnection()}
                  disabled={testing || connecting}
                  className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Activity className="w-3.5 h-3.5 text-blue-600" />
                  <span>{testing ? 'Testing...' : 'Test Ping'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleConnectLive}
                  disabled={testing || connecting}
                  className="py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{connecting ? 'Connecting...' : 'Connect & Hydrate'}</span>
                </button>
              </div>
            </form>

            {testResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                  testResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {testResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600" />
                  )}
                  <span>{testResult.success ? 'Connection Verified' : 'Connection Notice'}</span>
                </div>
                <p className="text-xs break-words">{testResult.message}</p>
                {testResult.pingMs !== undefined && (
                  <p className="text-xs font-mono tabular-nums">Latency: {testResult.pingMs} ms</p>
                )}
              </div>
            )}
          </div>

          {/* Synchronization & Persistence Controls */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Replication &amp; Sync Controls</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Keep local persistent storage and remote MongoDB collections aligned
              </p>
            </div>

            <div className="space-y-3">
              <div className="p-4 border border-slate-200 rounded-xl flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">Push All Collections to MongoDB</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Writes every local collection and configuration snapshot up to the active MongoDB server.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={syncing}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex-shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {syncing ? 'Syncing...' : 'Push Sync'}
                </button>
              </div>

              <div className="p-4 border border-slate-200 rounded-xl flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">Pull &amp; Hydrate from MongoDB</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Reloads collections and restores uploaded media files from live MongoDB into active memory.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handlePullFromMongo}
                  disabled={pulling || !status?.connected}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold flex-shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {pulling ? 'Pulling...' : 'Pull State'}
                </button>
              </div>
            </div>

            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                Bi-directional redundancy is active: mutations write immediately to persistent disk storage and replicate asynchronously to MongoDB.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 3: BACKUPS, SERVER SNAPSHOTS & JSON IMPORT/EXPORT
         ========================================================= */}
      {activeTab === 'backups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Server Snapshots Manager */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Server Database Snapshots</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Point-in-time server snapshots with automatic pre-restore safety backups
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadFullExport}
                disabled={exportingFull}
                className="flex items-center gap-2 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Full JSON</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={snapshotLabel}
                onChange={e => setSnapshotLabel(e.target.value)}
                placeholder="Snapshot tag (e.g. pre_update)"
                className="flex-1 px-3.5 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <button
                type="button"
                onClick={handleCreateSnapshot}
                disabled={creatingSnapshot}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                <span>{creatingSnapshot ? 'Saving...' : 'Create Snapshot'}</span>
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              {loadingSnapshots ? (
                <div className="p-8 text-center text-xs text-slate-500">Loading snapshots...</div>
              ) : snapshots.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No snapshots created yet. Create a snapshot above before major operations.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 px-4">Snapshot File</th>
                      <th className="py-2.5 px-4">Size &amp; Records</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshots.map(snap => (
                      <tr key={snap.filename} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-mono font-medium text-slate-900">{snap.filename}</div>
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {formatDateShort(snap.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {formatBytes(snap.sizeBytes)}
                          {snap.totalRecords !== undefined && ` · ${snap.totalRecords.toLocaleString()} docs`}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDownloadSnapshot(snap.filename)}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer"
                            >
                              Download
                            </button>
                            <button
                              type="button"
                              onClick={() => setRestoreConfirmSnapshot(snap.filename)}
                              className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg font-semibold cursor-pointer"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSnapshot(snap.filename)}
                              className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Delete Snapshot"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Import / Selective Restore from JSON */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Import &amp; Selective Restore</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload a previously exported JSON backup to merge or replace specific collections
              </p>
            </div>

            <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl bg-slate-50 cursor-pointer transition-colors text-center">
              <Upload className="w-6 h-6 text-blue-600 mb-2" />
              <span className="text-xs font-semibold text-slate-800">
                {importFilename ? importFilename : 'Choose JSON backup file to import'}
              </span>
              <span className="text-[11px] text-slate-500 mt-1">
                Supports full exports or individual collection backups
              </span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportFileSelect}
                className="hidden"
              />
            </label>

            {importPayload && (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Import Strategy</span>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        importMode === 'merge' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Merge by ID
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        importMode === 'replace' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Replace Selected
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Collections in Backup ({importSelectedCols.length})</span>
                    <button
                      type="button"
                      onClick={() => {
                        const source = importPayload?.collections || importPayload;
                        const allKeys = Object.keys(source || {}).filter(k =>
                          allCollectionsList.some(c => c.key === k)
                        );
                        setImportSelectedCols(
                          importSelectedCols.length === allKeys.length ? [] : allKeys
                        );
                      }}
                      className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
                    >
                      Toggle All
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 bg-slate-50">
                    {Object.keys(importPayload?.collections || importPayload || {})
                      .filter(k => allCollectionsList.some(c => c.key === k))
                      .map(colKey => {
                        const rawVal = (importPayload?.collections || importPayload)[colKey];
                        const count = Array.isArray(rawVal) ? rawVal.length : 1;
                        const checked = importSelectedCols.includes(colKey);
                        return (
                          <label key={colKey} className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-white cursor-pointer text-xs">
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setImportSelectedCols(prev =>
                                    prev.includes(colKey) ? prev.filter(x => x !== colKey) : [...prev, colKey]
                                  )
                                }
                                className="rounded border-slate-300 text-blue-600"
                              />
                              <span className="font-mono text-slate-800">{colKey}</span>
                            </span>
                            <span className="text-slate-500 tabular-nums">{count}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRunImport}
                  disabled={importing || importSelectedCols.length === 0}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {importing
                    ? 'Importing & Syncing...'
                    : `Import ${importSelectedCols.length} Collection(s) (${importMode === 'replace' ? 'Replace' : 'Merge'})`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 4: INDEXES, INTEGRITY CHECKS & MAINTENANCE TOOLS
         ========================================================= */}
      {activeTab === 'maintenance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Schema Integrity Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Schema Integrity Check</h3>
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-xs text-slate-500">
                Scans every collection for missing or duplicate document IDs and validates structural health.
              </p>
              {diagnostics?.integrity && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1 tabular-nums">
                  <div className="font-semibold text-slate-900">
                    {diagnostics.integrity.healthy
                      ? 'Healthy — Zero integrity issues'
                      : `${diagnostics.integrity.issues.length} issue group(s) detected`}
                  </div>
                  <div className="text-slate-500">
                    Checked {diagnostics.integrity.totalDocumentsChecked.toLocaleString()} docs across{' '}
                    {diagnostics.integrity.totalCollectionsChecked} collections
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleIntegrityCheck(false)}
                  disabled={runningIntegrity}
                  className="flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Scan Now
                </button>
                <button
                  type="button"
                  onClick={() => handleIntegrityCheck(true)}
                  disabled={runningIntegrity}
                  className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Scan &amp; Repair
                </button>
              </div>
            </div>

            {/* Log & Alert Pruning Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Prune High-Volume Logs</h3>
                <Scissors className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-xs text-slate-500">
                Trim older audit logs, email logs, or incoming alert history while preserving recent records.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={pruneCollection}
                  onChange={e => setPruneCollection(e.target.value as any)}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 text-slate-800 font-medium"
                >
                  <option value="activityLogs">Activity Logs</option>
                  <option value="emailLogs">Email Logs</option>
                  <option value="paymentAlerts">Payment Alerts</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={pruneKeepCount}
                  onChange={e => setPruneKeepCount(Number(e.target.value))}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-900 tabular-nums"
                  placeholder="Keep latest"
                />
              </div>
              <button
                type="button"
                onClick={handlePruneLogs}
                disabled={pruningLogs}
                className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {pruningLogs ? 'Pruning...' : `Keep Latest ${pruneKeepCount} Records`}
              </button>
            </div>

            {/* Clean Slate Purge Demo Data Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Clean Slate Reset</h3>
                <Trash2 className="w-4 h-4 text-rose-600" />
              </div>
              <p className="text-xs text-slate-500">
                Remove initial sample programs, events, news, team, and gallery mock entries while keeping user accounts and applications intact.
              </p>
              <button
                type="button"
                onClick={() => setShowPurgeConfirm(true)}
                className="w-full py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Purge Demo / Mock Records
              </button>
            </div>
          </div>

          {/* MongoDB Indexes & Storage Diagnostics */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">MongoDB Indexes &amp; Storage Telemetry</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live collection counts, storage allocation, and query index verification
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchDiagnostics}
                  disabled={loadingDiagnostics}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  {loadingDiagnostics ? 'Refreshing...' : 'Refresh Stats'}
                </button>
                <button
                  type="button"
                  onClick={handleRebuildIndexes}
                  disabled={rebuildingIndexes || !status?.connected}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {rebuildingIndexes ? 'Rebuilding...' : 'Verify & Rebuild Indexes'}
                </button>
              </div>
            </div>

            {diagnostics?.mongoDiagnostics?.connected ? (
              <>
                {diagnostics.mongoDiagnostics.dbStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="text-slate-500 block">Data Size</span>
                      <span className="text-sm font-bold text-slate-900">
                        {formatBytes(diagnostics.mongoDiagnostics.dbStats.dataSizeBytes)}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="text-slate-500 block">Storage Size</span>
                      <span className="text-sm font-bold text-slate-900">
                        {formatBytes(diagnostics.mongoDiagnostics.dbStats.storageSizeBytes)}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="text-slate-500 block">Index Size</span>
                      <span className="text-sm font-bold text-slate-900">
                        {formatBytes(diagnostics.mongoDiagnostics.dbStats.indexSizeBytes)}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="text-slate-500 block">Mongo Objects</span>
                      <span className="text-sm font-bold text-slate-900">
                        {diagnostics.mongoDiagnostics.dbStats.objects.toLocaleString()}
                      </span>
                    </div>
                  </div>
                )}

                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-4">MongoDB Collection</th>
                        <th className="py-2.5 px-4">Documents</th>
                        <th className="py-2.5 px-4">Active Indexes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {diagnostics.mongoDiagnostics.collections.map(col => (
                        <tr key={col.name} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{col.name}</td>
                          <td className="py-2.5 px-4 tabular-nums text-slate-700">{col.count.toLocaleString()}</td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                            {col.indexes.map(i => `${i.name}${i.unique ? ' (unique)' : ''}`).join(', ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                MongoDB server is not currently connected. Local persistent engine is handling all database operations. Connect a MongoDB URI in the Connection tab to view live cluster storage stats and index telemetry.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          DOCUMENT INSPECTOR / JSON EDITOR MODAL
         ========================================================= */}
      {docModalMode && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {docModalMode === 'create'
                    ? `Insert Document — ${activeColMeta?.label || selectedCol}`
                    : docModalMode === 'edit'
                    ? `Edit Document — ${activeDoc?.id || selectedCol}`
                    : `Document Inspector — ${activeDoc?.id || activeDoc?.filename || selectedCol}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">{selectedCol}</p>
              </div>
              <button
                type="button"
                onClick={() => setDocModalMode(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {selectedCol === 'media' && activeDoc?.filename && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-4">
                  <div className="w-20 h-20 rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center flex-shrink-0">
                    <img
                      src={`/uploads/${encodeURIComponent(activeDoc.filename)}`}
                      alt={activeDoc.filename}
                      className="w-full h-full object-cover"
                      onError={e => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                  <div className="text-xs space-y-1 min-w-0">
                    <div className="font-mono font-semibold text-slate-900 truncate flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                      <span>{activeDoc.filename}</span>
                    </div>
                    <div className="text-slate-500">
                      {activeDoc.mimeType} · {formatBytes(activeDoc.size)} · Source: {activeDoc.source}
                    </div>
                  </div>
                </div>
              )}

              {jsonError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium">
                  {jsonError}
                </div>
              )}

              {docModalMode === 'view' ? (
                <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-xs font-mono overflow-x-auto leading-relaxed">
                  {jsonEditorText}
                </pre>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>JSON Payload</span>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          setJsonEditorText(JSON.stringify(JSON.parse(jsonEditorText), null, 2));
                          setJsonError(null);
                        } catch (e: any) {
                          setJsonError(e.message);
                        }
                      }}
                      className="text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
                    >
                      Format JSON
                    </button>
                  </div>
                  <textarea
                    value={jsonEditorText}
                    onChange={e => setJsonEditorText(e.target.value)}
                    rows={16}
                    spellCheck={false}
                    className="w-full p-4 bg-slate-950 text-emerald-300 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(jsonEditorText);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1500);
                }}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId ? 'Copied' : 'Copy JSON'}</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setDocModalMode(null)}
                  className="px-4 py-2 border border-slate-200 bg-white text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                {docModalMode === 'view' && selectedCol !== 'media' && (
                  <button
                    type="button"
                    onClick={() => setDocModalMode('edit')}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Switch to Edit Mode
                  </button>
                )}
                {(docModalMode === 'edit' || docModalMode === 'create') && (
                  <button
                    type="button"
                    onClick={handleSaveDocument}
                    disabled={savingDoc}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingDoc ? 'Saving...' : docModalMode === 'create' ? 'Insert Document' : 'Save Changes'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Records Confirmation Modal */}
      {deleteTargetIds && deleteTargetIds.length > 0 && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Delete {deleteTargetIds.length} Document{deleteTargetIds.length === 1 ? '' : 's'}?
                </h3>
                <p className="text-xs text-slate-500">
                  Collection: <span className="font-mono">{selectedCol}</span>
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
              This permanently removes the selected document(s) from both local storage and synchronized MongoDB collections.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTargetIds(null)}
                disabled={deletingRecords}
                className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRecords}
                disabled={deletingRecords}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {deletingRecords ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Empty Collection Confirmation Modal */}
      {clearModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Empty Entire Collection</h3>
                <p className="text-xs text-slate-500">All documents in {activeColMeta?.label} will be deleted.</p>
              </div>
            </div>
            <div className="space-y-2">
              <label className="block text-xs text-slate-700">
                Type <code className="font-mono font-bold text-rose-700">{selectedCol}</code> to confirm:
              </label>
              <input
                type="text"
                value={clearConfirmInput}
                onChange={e => setClearConfirmInput(e.target.value)}
                placeholder={selectedCol}
                className="w-full px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              />
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                disabled={clearingCollection}
                className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEmptyCollection}
                disabled={clearingCollection || clearConfirmInput.trim() !== selectedCol}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {clearingCollection ? 'Emptying...' : 'Empty Collection'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Snapshot Confirmation Modal */}
      {restoreConfirmSnapshot && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Restore Database Snapshot?</h3>
                <p className="text-xs font-mono text-slate-500">{restoreConfirmSnapshot}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
              An automatic pre-restore snapshot of your current live database will be saved first before restoring this snapshot and syncing to MongoDB.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRestoreConfirmSnapshot(null)}
                disabled={restoringSnapshot}
                className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRestoreSnapshot}
                disabled={restoringSnapshot}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {restoringSnapshot ? 'Restoring...' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Purge Confirmation Modal */}
      {showPurgeConfirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Purge Demo / Mock Records?</h3>
                <p className="text-xs text-slate-500">Removes sample programs, events, news, team and gallery items.</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed">
              Your users, admin accounts, applications, memberships, payments, and contact messages are preserved. Only initial demo CMS entries will be cleared.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowPurgeConfirm(false)}
                disabled={purging}
                className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePurgeMockData}
                disabled={purging}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{purging ? 'Purging...' : 'Yes, Purge Mock Data'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
