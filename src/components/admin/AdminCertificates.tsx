import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Plus,
  Search,
  RefreshCw,
  Download,
  Mail,
  Eye,
  Printer,
  Link2,
  Ban,
  RotateCcw,
  Trash2,
  Send,
  X,
  Paperclip,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Users,
  FolderDown
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import type { EventCertificate } from '../../types.ts';
import {
  CERTIFICATE_CATEGORIES,
  CERTIFICATE_PRESET_TEMPLATES,
  CERTIFICATE_TEMPLATE_GROUPS,
  CERTIFICATE_THEMES,
  CertificateTemplateGroup,
  getCertificateThemeSpec
} from '../../lib/certificateTemplates.ts';
import { CertificateStudioModal } from './CertificateStudioModal.tsx';
import { BulkCertificateModal } from './BulkCertificateModal.tsx';

export const AdminCertificates: React.FC = () => {
  const { currentUser, addToast, setAdminTab } = useApp();
  const [certificates, setCertificates] = useState<EventCertificate[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'standalone' | 'event'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [themeFilter, setThemeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Revoked'>('All');

  // Studio Modal
  const [studioOpen, setStudioOpen] = useState(false);
  const [editingCert, setEditingCert] = useState<EventCertificate | null>(null);
  const [initialPresetId, setInitialPresetId] = useState<string | null>(null);
  const [galleryGroup, setGalleryGroup] = useState<CertificateTemplateGroup>('All');
  const [showAllPresets, setShowAllPresets] = useState(false);

  // Print-Ready PDF Preview Modal
  const [previewPdfCert, setPreviewPdfCert] = useState<EventCertificate | null>(null);

  // Email Dispatch Modal
  const [emailModalCert, setEmailModalCert] = useState<EventCertificate | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('');
  const [emailCustomNote, setEmailCustomNote] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Revoke & Delete Modals
  const [revokeTarget, setRevokeTarget] = useState<EventCertificate | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<EventCertificate | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Bulk Issue & Registry Multi-Select Email
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [selectedCertIds, setSelectedCertIds] = useState<Set<string>>(new Set());
  const [bulkEmailOpen, setBulkEmailOpen] = useState(false);
  const [bulkEmailCc, setBulkEmailCc] = useState('');
  const [bulkEmailNote, setBulkEmailNote] = useState('');
  const [bulkAttachPdf, setBulkAttachPdf] = useState(true);
  const [sendingBulkEmail, setSendingBulkEmail] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const canIssue = ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'EVENT_COORDINATOR'].includes(
    currentUser?.role || ''
  );
  const canDelete = ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR'].includes(
    currentUser?.role || ''
  );

  const fetchCertificates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/event-certificates');
      if (!res.ok) throw new Error('Failed to load certificates registry');
      const data = await res.json();
      setCertificates(Array.isArray(data) ? data : []);
    } catch (err: any) {
      addToast(err.message || 'Could not load certificates.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchCertificates();
  }, [fetchCertificates]);

  const stats = useMemo(() => {
    const total = certificates.length;
    const active = certificates.filter(c => c.status !== 'Revoked').length;
    const revoked = certificates.filter(c => c.status === 'Revoked').length;
    const standalone = certificates.filter(c => c.isStandalone || c.eventId === 'custom').length;
    const eventCerts = total - standalone;
    const downloads = certificates.reduce((s, c) => s + (c.downloadCount || 0), 0);
    const emails = certificates.reduce(
      (s, c) => s + (c.emailNotificationCount || (c.lastEmailSentAt ? 1 : 0)),
      0
    );
    return { total, active, revoked, standalone, eventCerts, downloads, emails };
  }, [certificates]);

  const filteredCertificates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return certificates.filter(cert => {
      const isCustom = Boolean(cert.isStandalone) || cert.eventId === 'custom';
      if (sourceFilter === 'standalone' && !isCustom) return false;
      if (sourceFilter === 'event' && isCustom) return false;
      if (statusFilter !== 'All' && cert.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && cert.certificateType !== categoryFilter) return false;
      if (themeFilter !== 'All' && (cert.templateTheme || 'royal-ivory') !== themeFilter) return false;

      if (!q) return true;
      return (
        cert.certificateCode.toLowerCase().includes(q) ||
        cert.recipientName.toLowerCase().includes(q) ||
        (cert.recipientEmail || '').toLowerCase().includes(q) ||
        (cert.eventTitle || '').toLowerCase().includes(q) ||
        (cert.awardLabel || '').toLowerCase().includes(q) ||
        (cert.roleLabel || '').toLowerCase().includes(q) ||
        (cert.certificateType || '').toLowerCase().includes(q) ||
        (cert.signatoryName || '').toLowerCase().includes(q)
      );
    });
  }, [certificates, search, sourceFilter, categoryFilter, themeFilter, statusFilter]);

  const openNewStudio = (presetId?: string) => {
    setEditingCert(null);
    setInitialPresetId(presetId || null);
    setStudioOpen(true);
  };

  const openEditStudio = (cert: EventCertificate) => {
    setEditingCert(cert);
    setInitialPresetId(null);
    setStudioOpen(true);
  };

  const openEmailDialog = (cert: EventCertificate) => {
    setEmailModalCert(cert);
    setEmailTo(cert.recipientEmail || '');
    setEmailCc('');
    setEmailCustomNote('');
    setAttachPdf(true);
  };

  const handleDownloadPdf = async (cert: EventCertificate) => {
    try {
      const res = await authFetch(
        `/api/event-certificates/${encodeURIComponent(cert.id)}/pdf?disposition=attachment&t=${Date.now()}`
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = cert.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
      a.download = `NexGen-Certificate-${cert.certificateCode}-${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      addToast(`Downloaded ${cert.certificateCode}.pdf`, 'success');
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Could not download PDF.', 'error');
    }
  };

  const handleCopyVerifyLink = async (cert: EventCertificate) => {
    const url = `${window.location.origin}/track?code=${encodeURIComponent(cert.certificateCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      addToast(`Copied verification link for ${cert.certificateCode}.`, 'success');
    } catch {
      addToast('Could not copy link automatically.', 'error');
    }
  };

  const handleSendEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailModalCert) return;
    if (!emailTo.trim()) {
      addToast('Please enter a recipient email address.', 'error');
      return;
    }

    setSendingEmail(true);
    try {
      const res = await authFetch(
        `/api/admin/event-certificates/${encodeURIComponent(emailModalCert.id)}/notify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailTo.trim(),
            cc: emailCc.trim() || undefined,
            customNote: emailCustomNote.trim() || undefined,
            attachPdf
          })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send certificate email.');
      addToast(
        `Certificate ${emailModalCert.certificateCode} emailed to ${emailTo.trim()}!`,
        'success'
      );
      setEmailModalCert(null);
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Failed to dispatch certificate email.', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleStatusChange = async (cert: EventCertificate, status: 'Active' | 'Revoked', reason?: string) => {
    setUpdatingStatus(true);
    try {
      const res = await authFetch(
        `/api/admin/event-certificates/${encodeURIComponent(cert.id)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status,
            reason: status === 'Revoked' ? reason?.trim() || 'Revoked by administrator.' : undefined
          })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Status update failed');
      addToast(
        status === 'Revoked'
          ? `Certificate ${cert.certificateCode} has been revoked.`
          : `Certificate ${cert.certificateCode} reinstated.`,
        status === 'Revoked' ? 'info' : 'success'
      );
      setRevokeTarget(null);
      setRevokeReason('');
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Could not update status.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    if (deleteConfirmText.trim() !== deleteTarget.certificateCode) {
      addToast('Type the exact serial code to confirm deletion.', 'error');
      return;
    }
    setDeleting(true);
    try {
      const res = await authFetch(
        `/api/admin/event-certificates/${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      addToast(`Deleted certificate ${deleteTarget.certificateCode}.`, 'info');
      if (previewPdfCert?.id === deleteTarget.id) setPreviewPdfCert(null);
      setDeleteTarget(null);
      setDeleteConfirmText('');
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Could not delete certificate.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const selectedCertificates = useMemo(
    () => certificates.filter(c => selectedCertIds.has(c.id)),
    [certificates, selectedCertIds]
  );

  const selectedEligibleForEmail = useMemo(
    () =>
      selectedCertificates.filter(
        c =>
          c.status !== 'Revoked' &&
          Boolean(c.recipientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.recipientEmail.trim()))
      ),
    [selectedCertificates]
  );

  const allFilteredSelected =
    filteredCertificates.length > 0 && filteredCertificates.every(c => selectedCertIds.has(c.id));

  const toggleSelectCert = (id: string) => {
    setSelectedCertIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedCertIds(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const c of filteredCertificates) next.delete(c.id);
      } else {
        for (const c of filteredCertificates) next.add(c.id);
      }
      return next;
    });
  };

  const handleBulkEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedEligibleForEmail.length === 0) {
      addToast('No selected active certificates have valid email addresses.', 'error');
      return;
    }
    setSendingBulkEmail(true);
    try {
      const res = await authFetch('/api/admin/event-certificates/bulk-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          certificateIds: selectedEligibleForEmail.map(c => c.id),
          cc: bulkEmailCc.trim() || undefined,
          customNote: bulkEmailNote.trim() || undefined,
          attachPdf: bulkAttachPdf
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk email failed.');
      addToast(
        `Sent ${data.sentCount} certificate email(s)${data.failedCount ? `, ${data.failedCount} failed` : ''}!`,
        data.failedCount > 0 && data.sentCount === 0 ? 'error' : 'success'
      );
      setBulkEmailOpen(false);
      setBulkEmailCc('');
      setBulkEmailNote('');
      setSelectedCertIds(new Set());
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Could not dispatch bulk emails.', 'error');
    } finally {
      setSendingBulkEmail(false);
    }
  };

  const handleBulkDownloadZip = async () => {
    if (selectedCertificates.length === 0) {
      addToast('Please select at least one certificate to download.', 'error');
      return;
    }
    setDownloadingZip(true);
    try {
      const res = await authFetch('/api/admin/event-certificates/bulk-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          certificateIds: selectedCertificates.map(c => c.id)
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not create ZIP archive.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = `NexGen-Certificates-Batch-${stamp}-${selectedCertificates.length}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      addToast(`Downloaded ${selectedCertificates.length} certificate(s) as ZIP!`, 'success');
      fetchCertificates();
    } catch (err: any) {
      addToast(err.message || 'Bulk download failed.', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 tracking-tight">
            Official Certificates &amp; Awards Studio
          </h1>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Issue customized appreciation, volunteer service, leadership, speaker &amp; award certificates across 5 luxury landscape templates with shared seals, live preview, and QR verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchCertificates}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setAdminTab('official-letters')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            <span>Manage Seals</span>
          </button>

          {canIssue && (
            <>
              <button
                type="button"
                onClick={() => setBulkModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Bulk Issue &amp; Email</span>
              </button>
              <button
                type="button"
                onClick={() => openNewStudio()}
                className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-amber-300" />
                <span>Create Custom Certificate</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Flat KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Issued
          </div>
          <div className="text-2xl font-serif font-bold text-slate-900 mt-1 tabular-nums">
            {stats.total}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {stats.standalone} custom · {stats.eventCerts} event
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            Active &amp; Verified
          </div>
          <div className="text-2xl font-serif font-bold text-emerald-800 mt-1 tabular-nums">
            {stats.active}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {stats.revoked} revoked
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-800">
            Member Awards
          </div>
          <div className="text-2xl font-serif font-bold text-indigo-950 mt-1 tabular-nums">
            {stats.standalone}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Appreciation &amp; custom
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
            PDF Downloads
          </div>
          <div className="text-2xl font-serif font-bold text-slate-900 mt-1 tabular-nums">
            {stats.downloads}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {stats.emails} emails dispatched
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 col-span-2 md:col-span-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Available Templates
          </div>
          <div className="text-2xl font-serif font-bold text-slate-900 mt-1 tabular-nums">
            {CERTIFICATE_PRESET_TEMPLATES.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Across {CERTIFICATE_THEMES.length} design themes
          </div>
        </div>
      </div>

      {/* Quick-Start Pre-Ready Template Gallery */}
      {canIssue && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-serif font-bold text-base text-slate-900">
                Pre-Ready Certificate Templates ({CERTIFICATE_PRESET_TEMPLATES.length})
              </h2>
              <p className="text-xs text-slate-500">
                Click any card to open the live studio — draw or upload your own signatures, pick 1 or 2 signatories, and edit every line of text.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {CERTIFICATE_TEMPLATE_GROUPS.map(group => {
                const active = galleryGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    onClick={() => {
                      setGalleryGroup(group);
                      if (group !== 'All') setShowAllPresets(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-indigo-950 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {group}
                  </button>
                );
              })}
            </div>
          </div>

          {(() => {
            const groupItems =
              galleryGroup === 'All'
                ? CERTIFICATE_PRESET_TEMPLATES
                : CERTIFICATE_PRESET_TEMPLATES.filter(p => p.group === galleryGroup);
            const shown = showAllPresets || galleryGroup !== 'All' ? groupItems : groupItems.slice(0, 6);
            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
                  {shown.map(preset => {
                    const theme = getCertificateThemeSpec(preset.recommendedTheme);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => openNewStudio(preset.id)}
                        className="text-left rounded-xl border border-slate-200 hover:border-indigo-900 bg-white overflow-hidden transition-colors cursor-pointer group flex flex-col"
                      >
                        <div
                          className="h-16 w-full relative border-b border-slate-200/80 flex flex-col items-center justify-center px-2"
                          style={{ background: theme.swatchGradient }}
                        >
                          <div
                            className="absolute inset-1.5 border rounded-[3px]"
                            style={{
                              borderColor: theme.isDark ? 'rgba(212,175,55,0.65)' : 'rgba(22,42,77,0.28)'
                            }}
                          />
                          <div
                            className="font-serif font-bold text-[10px] tracking-widest leading-none truncate max-w-full"
                            style={{ color: theme.primary }}
                          >
                            {preset.customTitle}
                          </div>
                          <div
                            className="text-[7px] font-bold tracking-wider leading-none mt-1 truncate max-w-full"
                            style={{ color: theme.accent }}
                          >
                            {preset.customSubtitle}
                          </div>
                          <div className="flex items-center gap-3 mt-1.5 opacity-60">
                            <span
                              className="w-5 h-[1px]"
                              style={{ backgroundColor: theme.isDark ? theme.accent : theme.primary }}
                            />
                            {preset.recommendedSignatures === 2 && (
                              <span
                                className="w-5 h-[1px]"
                                style={{ backgroundColor: theme.isDark ? theme.accent : theme.primary }}
                              />
                            )}
                          </div>
                        </div>
                        <div className="p-2.5 flex-1 flex flex-col justify-between">
                          <div>
                            <div className="font-bold text-[11.5px] text-slate-900 group-hover:text-indigo-950 leading-snug">
                              {preset.label}
                            </div>
                            <div className="text-[10.5px] text-slate-500 mt-0.5 line-clamp-2 leading-tight">
                              {preset.shortDesc}
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-medium text-slate-400 mt-2">
                            <span className="truncate">{theme.name.split(' ')[0]}</span>
                            <span className="shrink-0 font-semibold">
                              {preset.recommendedSignatures === 2 ? '2 Signs' : '1 Sign'}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {galleryGroup === 'All' && CERTIFICATE_PRESET_TEMPLATES.length > 6 && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAllPresets(prev => !prev)}
                      className="px-4 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {showAllPresets
                        ? 'Show Fewer Templates'
                        : `View All ${CERTIFICATE_PRESET_TEMPLATES.length} Pre-Ready Certificates`}
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by serial #, recipient, email, award, occasion, or signatory..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold"
            >
              <option value="All">All Categories</option>
              {CERTIFICATE_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={themeFilter}
              onChange={e => setThemeFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold"
            >
              <option value="All">All Design Themes</option>
              {CERTIFICATE_THEMES.map(th => (
                <option key={th.id} value={th.id}>
                  {th.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all' as const, label: `All (${stats.total})` },
              { id: 'standalone' as const, label: `Custom & Member Awards (${stats.standalone})` },
              { id: 'event' as const, label: `Event & Meeting (${stats.eventCerts})` }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  sourceFilter === opt.id
                    ? 'bg-indigo-950 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', 'Active', 'Revoked'] as const).map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st === 'All' ? 'All Statuses' : st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Registry Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        {selectedCertIds.size > 0 && (
          <div className="px-4 py-2.5 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold tabular-nums">
              {selectedCertIds.size} certificate{selectedCertIds.size === 1 ? '' : 's'} selected
              {canIssue && (
                <>
                  {' · '}
                  <span className="text-amber-300">{selectedEligibleForEmail.length} ready to email</span>
                </>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingZip}
                onClick={handleBulkDownloadZip}
                className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FolderDown className="w-3.5 h-3.5" />
                <span>
                  {downloadingZip
                    ? 'Preparing ZIP...'
                    : `Download ZIP (${selectedCertificates.length})`}
                </span>
              </button>
              {canIssue && (
                <button
                  type="button"
                  disabled={selectedEligibleForEmail.length === 0}
                  onClick={() => setBulkEmailOpen(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Email All Selected ({selectedEligibleForEmail.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedCertIds(new Set())}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10.5px]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    className="w-3.5 h-3.5 accent-indigo-950 cursor-pointer"
                    aria-label="Select all visible certificates"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Serial # &amp; Type</th>
                <th className="py-3 px-4 font-semibold">Recipient</th>
                <th className="py-3 px-4 font-semibold">Award &amp; Occasion</th>
                <th className="py-3 px-4 font-semibold">Theme &amp; Signatory</th>
                <th className="py-3 px-4 font-semibold">Status &amp; Activity</th>
                <th className="py-3 px-4 font-semibold text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading certificates registry...
                  </td>
                </tr>
              ) : filteredCertificates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center space-y-2.5">
                    <Award className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="font-serif font-bold text-sm text-slate-800">
                      No Certificates Match Your Filters
                    </div>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Issue your first customized Appreciation, Volunteer Service, or Leadership certificate using one of the templates above.
                    </p>
                    {canIssue && (
                      <button
                        type="button"
                        onClick={() => openNewStudio()}
                        className="mt-1 px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-300" />
                        <span>Create Custom Certificate</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredCertificates.map(cert => {
                  const theme = getCertificateThemeSpec(cert.templateTheme);
                  const displayName = [cert.recipientTitle, cert.recipientName].filter(Boolean).join(' ');
                  const isCustom = Boolean(cert.isStandalone) || cert.eventId === 'custom';
                  const emailsSent = cert.emailNotificationCount || (cert.lastEmailSentAt ? 1 : 0);
                  const isSelected = selectedCertIds.has(cert.id);

                  return (
                    <tr
                      key={cert.id}
                      className={`transition-colors ${isSelected ? 'bg-indigo-50/60' : 'hover:bg-slate-50/80'}`}
                    >
                      <td className="py-3.5 pl-4 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectCert(cert.id)}
                          className="w-3.5 h-3.5 accent-indigo-950 cursor-pointer mt-0.5"
                          aria-label={`Select certificate ${cert.certificateCode}`}
                        />
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="font-mono font-bold text-indigo-950 block">
                          {cert.certificateCode}
                        </span>
                        <span className="text-[10.5px] text-slate-600 block mt-0.5">
                          {cert.certificateType} · {isCustom ? 'Custom' : 'Event'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <strong className="text-slate-900 block">{displayName}</strong>
                        <span className="text-[11px] text-slate-500 block">
                          {cert.recipientEmail || cert.city || 'No email on file'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-xs">
                        <strong className="text-slate-800 block truncate">
                          {cert.awardLabel || cert.roleLabel}
                        </strong>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {cert.eventTitle}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-sm border border-black/15 shrink-0 inline-block"
                            style={{ background: theme.swatchGradient }}
                          />
                          <span className="text-[11px] font-medium text-slate-700">{theme.name}</span>
                        </div>
                        <span className="text-[10.5px] text-slate-500 block mt-0.5 truncate max-w-[170px]">
                          {cert.signatoryName}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            cert.status === 'Revoked' ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {cert.status === 'Revoked' ? (
                            <Ban className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{cert.status === 'Revoked' ? 'Revoked' : 'Active'}</span>
                        </span>
                        <div className="text-[10.5px] text-slate-500 mt-0.5 tabular-nums">
                          {cert.downloadCount || 0} PDF · {emailsSent} email{emailsSent === 1 ? '' : 's'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewPdfCert(cert)}
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 cursor-pointer"
                            title="Print-Ready A4 PDF Preview"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditStudio(cert)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-indigo-950 cursor-pointer"
                            title="Open in Certificate Studio"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(cert)}
                            className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                            title="Download Official A4 PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {canIssue && cert.status !== 'Revoked' && (
                            <button
                              type="button"
                              onClick={() => openEmailDialog(cert)}
                              className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer"
                              title="Send Certificate PDF by Email"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyVerifyLink(cert)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="Copy Verification Link"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>
                          {canIssue &&
                            (cert.status === 'Revoked' ? (
                              <button
                                type="button"
                                disabled={updatingStatus}
                                onClick={() => handleStatusChange(cert, 'Active')}
                                className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="Reinstate Certificate"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Restore</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevokeTarget(cert);
                                  setRevokeReason('');
                                }}
                                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                title="Revoke Certificate"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            ))}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(cert);
                                setDeleteConfirmText('');
                              }}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-600 text-slate-500 hover:text-white cursor-pointer transition-colors"
                              title="Permanently Delete Certificate"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Certificate Studio Modal */}
      <CertificateStudioModal
        open={studioOpen}
        onClose={() => {
          setStudioOpen(false);
          setEditingCert(null);
          setInitialPresetId(null);
        }}
        existingCertificate={editingCert}
        initialPresetId={initialPresetId}
        onSaved={() => fetchCertificates()}
        onOpenSendEmail={saved => {
          setStudioOpen(false);
          openEmailDialog(saved);
        }}
      />

      {/* Bulk Issue & One-Click Email Wizard */}
      <BulkCertificateModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        onCompleted={() => fetchCertificates()}
      />

      {/* Bulk Email Selected Certificates Modal */}
      {bulkEmailOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Send className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-serif font-bold text-sm">Email Selected Certificates</h3>
                  <p className="text-[11px] text-slate-300 tabular-nums">
                    Sending to {selectedEligibleForEmail.length} recipient(s) with valid email addresses
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBulkEmailOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleBulkEmailSubmit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  CC Email (Optional)
                </label>
                <input
                  type="text"
                  value={bulkEmailCc}
                  onChange={e => setBulkEmailCc(e.target.value)}
                  placeholder="Comma-separated CC emails"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Personal Appreciation Note (Optional)
                </label>
                <textarea
                  rows={3}
                  value={bulkEmailNote}
                  onChange={e => setBulkEmailNote(e.target.value)}
                  placeholder="Add a warm note included in every recipient's email..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkAttachPdf}
                  onChange={e => setBulkAttachPdf(e.target.checked)}
                />
                <Paperclip className="w-4 h-4 text-indigo-700 shrink-0" />
                <div>
                  <span className="font-bold text-indigo-950 block">Attach Signed A4 Landscape PDF</span>
                  <span className="text-[11px] text-indigo-800">
                    Each person receives their own personalized PDF + QR verification link.
                  </span>
                </div>
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBulkEmailOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingBulkEmail}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {sendingBulkEmail
                      ? 'Sending Batch...'
                      : `Send All (${selectedEligibleForEmail.length})`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print-Ready A4 PDF Preview Modal */}
      {previewPdfCert && (
        <CertificatePdfPreviewModal
          cert={previewPdfCert}
          onClose={() => setPreviewPdfCert(null)}
          onDownload={() => handleDownloadPdf(previewPdfCert)}
        />
      )}

      {/* Email Dispatch Modal */}
      {emailModalCert && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Mail className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-serif font-bold text-sm">Email Official Certificate</h3>
                  <p className="text-[11px] text-slate-300 font-mono">
                    {emailModalCert.certificateCode} · {emailModalCert.recipientName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalCert(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendEmailSubmit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Recipient Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={emailTo}
                  onChange={e => setEmailTo(e.target.value)}
                  placeholder="Enter recipient email"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  CC Email (Optional)
                </label>
                <input
                  type="text"
                  value={emailCc}
                  onChange={e => setEmailCc(e.target.value)}
                  placeholder="Comma-separated CC emails"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Personal Appreciation Note (Optional)
                </label>
                <textarea
                  rows={3}
                  value={emailCustomNote}
                  onChange={e => setEmailCustomNote(e.target.value)}
                  placeholder="Add a warm congratulatory message inside the email..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPdf}
                  onChange={e => setAttachPdf(e.target.checked)}
                />
                <Paperclip className="w-4 h-4 text-indigo-700 shrink-0" />
                <div>
                  <span className="font-bold text-indigo-950 block">Attach Signed A4 Landscape PDF</span>
                  <span className="text-[11px] text-indigo-800">
                    Sends the print-ready PDF file along with online QR verification links.
                  </span>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEmailModalCert(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingEmail ? 'Sending...' : 'Send Certificate Email'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revoke Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div>
                <h4 className="font-serif font-bold text-base text-slate-900">
                  Revoke Certificate {revokeTarget.certificateCode}?
                </h4>
                <p className="text-xs text-slate-500">{revokeTarget.recipientName}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600">
              Revoking immediately marks public QR verification as <strong>REVOKED</strong> and blocks public downloads.
            </p>
            <textarea
              rows={2}
              value={revokeReason}
              onChange={e => setRevokeReason(e.target.value)}
              placeholder="Optional revocation reason"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => handleStatusChange(revokeTarget, 'Revoked', revokeReason)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {updatingStatus ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h4 className="font-serif font-bold text-base text-slate-900">
              Permanently Delete {deleteTarget.certificateCode}?
            </h4>
            <p className="text-xs text-slate-600">
              This removes the certificate for <strong>{deleteTarget.recipientName}</strong> completely and disables its QR link.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Type <span className="font-mono text-rose-700">{deleteTarget.certificateCode}</span> to confirm
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={e => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTarget.certificateCode}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmText('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting || deleteConfirmText.trim() !== deleteTarget.certificateCode}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const CertificatePdfPreviewModal: React.FC<{
  cert: EventCertificate;
  onClose: () => void;
  onDownload: () => void;
}> = ({ cert, onClose, onDownload }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setLoading(true);
    setError(null);
    authFetch(`/api/event-certificates/${encodeURIComponent(cert.id)}/pdf?disposition=inline&t=${Date.now()}`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to load certificate PDF preview.');
        return res.blob();
      })
      .then(blob => {
        if (!cancelled) {
          url = URL.createObjectURL(blob);
          setBlobUrl(url);
        }
      })
      .catch(err => {
        if (!cancelled) setError(err.message || 'Could not render PDF preview.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cert]);

  const handlePrint = () => {
    const iframe = document.getElementById('cert-pdf-preview-iframe') as HTMLIFrameElement | null;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-3xl max-w-5xl w-full h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        <div className="px-6 py-4 bg-slate-950 text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="text-[10px] text-amber-300 font-bold uppercase tracking-widest">
              Print-Ready A4 Landscape Certificate Preview
            </div>
            <h3 className="font-serif font-bold text-base mt-0.5">
              {cert.certificateCode} — {cert.recipientName}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="flex-1 bg-slate-100 flex items-center justify-center overflow-hidden p-3">
          {loading ? (
            <div className="text-xs text-slate-600 font-medium">Rendering print-ready PDF preview...</div>
          ) : error ? (
            <div className="p-6 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">Preview Error</p>
              <p className="text-xs text-slate-600">{error}</p>
            </div>
          ) : blobUrl ? (
            <iframe
              id="cert-pdf-preview-iframe"
              src={`${blobUrl}#toolbar=0&navpanes=0&scrollbar=0&view=Fit`}
              title="Certificate PDF Preview"
              className="w-full h-full rounded-2xl border border-slate-300 shadow-lg bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
