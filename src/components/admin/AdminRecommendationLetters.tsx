import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  RefreshCw,
  Download,
  Mail,
  Eye,
  Link2,
  Ban,
  RotateCcw,
  Trash2,
  CheckCircle2,
  ShieldCheck,
  Send,
  X,
  Paperclip
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import { RecommendationLetter } from '../../types.ts';
import { RecommendationLetterModal } from './RecommendationLetterModal.tsx';

export const AdminRecommendationLetters: React.FC = () => {
  const { currentUser, addToast } = useApp();
  const [letters, setLetters] = useState<RecommendationLetter[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'ACTIVE' | 'REVOKED' | 'EXPIRED'>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  // Studio Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLetter, setEditingLetter] = useState<RecommendationLetter | null>(null);

  // Send Email Modal State
  const [emailModalLetter, setEmailModalLetter] = useState<RecommendationLetter | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('');
  const [emailCustomNote, setEmailCustomNote] = useState('');
  const [attachPdf, setAttachPdf] = useState(true);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Revoke & Delete Confirm Modals
  const [revokeTarget, setRevokeTarget] = useState<RecommendationLetter | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RecommendationLetter | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isAdmin = currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPER_ADMIN';
  const canEdit =
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'SUPER_ADMIN' ||
    currentUser?.role === 'VOLUNTEER_MANAGER';

  const fetchLetters = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/recommendation-letters');
      if (!res.ok) throw new Error('Failed to load official letters');
      const data = await res.json();
      setLetters(Array.isArray(data) ? data : []);
    } catch (err: any) {
      addToast(err.message || 'Could not load official letters.', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchLetters();
  }, [fetchLetters]);

  const stats = useMemo(() => {
    const total = letters.length;
    const active = letters.filter(l => (l.effectiveStatus || 'ACTIVE') === 'ACTIVE').length;
    const revoked = letters.filter(l => l.effectiveStatus === 'REVOKED' || l.status === 'Revoked').length;
    const emailed = letters.reduce((acc, l) => acc + (l.emailNotificationCount || 0), 0);
    const downloads = letters.reduce((acc, l) => acc + (l.downloadCount || 0), 0);
    return { total, active, revoked, emailed, downloads };
  }, [letters]);

  const categoriesAvailable = useMemo(() => {
    const set = new Set<string>([
      'Designation Letter',
      'Recommendation Letter',
      'Experience & Service Letter',
      'Appreciation & Commendation',
      'Employment & Character Reference',
      'Visa & Delegation Support'
    ]);
    letters.forEach(l => {
      if (l.letterCategory?.trim()) set.add(l.letterCategory.trim());
    });
    return Array.from(set);
  }, [letters]);

  const filteredLetters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return letters.filter(letter => {
      const eff = letter.effectiveStatus || (letter.status === 'Revoked' ? 'REVOKED' : 'ACTIVE');
      if (statusFilter !== 'All' && eff !== statusFilter) return false;
      const cat = (letter.letterCategory || 'Recommendation Letter').trim();
      if (categoryFilter !== 'All' && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        letter.letterNumber.toLowerCase().includes(q) ||
        letter.recipientName.toLowerCase().includes(q) ||
        (letter.recipientEmail || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        letter.organizationRole.toLowerCase().includes(q) ||
        letter.programOrPurpose.toLowerCase().includes(q) ||
        letter.signatoryName.toLowerCase().includes(q)
      );
    });
  }, [letters, search, statusFilter, categoryFilter]);

  const openNewModal = () => {
    setEditingLetter(null);
    setModalOpen(true);
  };

  const openEditModal = (letter: RecommendationLetter) => {
    setEditingLetter(letter);
    setModalOpen(true);
  };

  const openSendEmailDialog = (letter: RecommendationLetter) => {
    setEmailModalLetter(letter);
    setEmailTo(letter.recipientEmail || '');
    setEmailCc('');
    setEmailCustomNote('');
    setAttachPdf(true);
  };

  const handleDownloadPdf = async (letter: RecommendationLetter) => {
    try {
      const res = await authFetch(
        `/api/recommendation-letters/${encodeURIComponent(letter.id)}/pdf?disposition=attachment`
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to download PDF');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NexGen-Letter-${letter.letterNumber}-${letter.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      addToast(`Downloaded ${letter.letterNumber}.pdf`, 'success');
      fetchLetters();
    } catch (err: any) {
      addToast(err.message || 'Could not download official PDF.', 'error');
    }
  };

  const handleCopyVerifyLink = async (letter: RecommendationLetter) => {
    const url = `${window.location.origin}/track?code=${encodeURIComponent(letter.letterNumber)}&token=${encodeURIComponent(
      letter.verificationToken
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      addToast(`Copied QR verification link for ${letter.letterNumber}.`, 'success');
    } catch {
      addToast('Could not copy link automatically.', 'error');
    }
  };

  const handleSendEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailModalLetter) return;
    if (!emailTo.trim()) {
      addToast('Please enter a recipient email address.', 'error');
      return;
    }

    setSendingEmail(true);
    try {
      const res = await authFetch(
        `/api/admin/recommendation-letters/${encodeURIComponent(emailModalLetter.id)}/notify`,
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
      if (!res.ok) {
        throw new Error(data.error || 'Failed to dispatch official letter email.');
      }

      addToast(
        `Official PDF (${emailModalLetter.letterNumber}) emailed to ${emailTo.trim()}!`,
        'success'
      );
      setEmailModalLetter(null);
      fetchLetters();
    } catch (err: any) {
      addToast(err.message || 'Failed to send email.', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleStatusChange = async (letter: RecommendationLetter, status: 'Active' | 'Revoked', reason?: string) => {
    setUpdatingStatus(true);
    try {
      const res = await authFetch(
        `/api/admin/recommendation-letters/${encodeURIComponent(letter.id)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, reason })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update status.');
      addToast(
        status === 'Revoked'
          ? `Letter ${letter.letterNumber} has been revoked.`
          : `Letter ${letter.letterNumber} reactivated.`,
        'success'
      );
      setRevokeTarget(null);
      setRevokeReason('');
      fetchLetters();
    } catch (err: any) {
      addToast(err.message || 'Failed to update letter status.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(
        `/api/admin/recommendation-letters/${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete letter.');
      addToast(`Deleted official letter ${deleteTarget.letterNumber}.`, 'success');
      setDeleteTarget(null);
      fetchLetters();
    } catch (err: any) {
      addToast(err.message || 'Could not delete letter.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 tracking-tight">
            Official Recommendation &amp; Designation Letters
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Issue Designation, Volunteer Service, Scholarship Recommendation, Appreciation, Reference &amp; Delegation letters with official seal, signature &amp; QR verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={fetchLetters}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={openNewModal}
              className="px-4 py-2 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Issue Official Letter</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Issued', value: stats.total, tone: 'text-slate-900' },
          { label: 'Active & Verified', value: stats.active, tone: 'text-emerald-700' },
          { label: 'Revoked', value: stats.revoked, tone: 'text-rose-700' },
          { label: 'Emails Dispatched', value: stats.emailed, tone: 'text-indigo-700' },
          { label: 'PDF Downloads', value: stats.downloads, tone: 'text-amber-700' }
        ].map(card => (
          <div
            key={card.label}
            className="bg-white rounded-xl border border-slate-200 px-4 py-3.5 flex flex-col justify-between"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {card.label}
            </span>
            <span className={`text-2xl font-serif font-bold mt-1 tabular-nums ${card.tone}`}>
              {card.value}
            </span>
          </div>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by letter #, name, email, role, or category..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-200"
          >
            <option value="All">All Letter Templates</option>
            {categoriesAvailable.map(cat => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['All', 'ACTIVE', 'REVOKED', 'EXPIRED'] as const).map(st => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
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

      {/* Registry Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading official letters registry...</div>
        ) : filteredLetters.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-serif font-bold text-slate-900">No Official Letters Found</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Click <strong>&ldquo;Issue Official Letter&rdquo;</strong> to select a verified Designation, Volunteer Experience, Scholarship Recommendation, Appreciation, or Reference template, auto-fill any volunteer or member, and dispatch by email.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4 font-semibold">Letter # &amp; Type</th>
                  <th className="py-3 px-4 font-semibold">Holder &amp; Contact</th>
                  <th className="py-3 px-4 font-semibold">Designation &amp; Purpose</th>
                  <th className="py-3 px-4 font-semibold">Signatory</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Activity</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLetters.map(letter => {
                  const eff = letter.effectiveStatus || (letter.status === 'Revoked' ? 'REVOKED' : 'ACTIVE');
                  const cat = letter.letterCategory || 'Recommendation Letter';
                  return (
                    <tr key={letter.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="font-mono font-bold text-indigo-950 block">{letter.letterNumber}</span>
                        <span className="text-[11px] font-medium text-slate-700 block">{cat}</span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(letter.issueDate || letter.issuedAt).toLocaleDateString()}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span className="font-semibold text-slate-900 block">
                          {[letter.recipientTitle, letter.recipientName].filter(Boolean).join(' ')}
                        </span>
                        <span className="text-[11px] text-slate-600 block">
                          {letter.recipientEmail || 'No email on file'}
                        </span>
                        {letter.referenceCode && (
                          <span className="text-[10px] font-mono text-indigo-700 block">
                            Ref: {letter.referenceCode}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-xs">
                        <span className="font-semibold text-slate-800 block">{letter.organizationRole}</span>
                        <span className="text-[11px] text-slate-600 block truncate">{letter.programOrPurpose}</span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <span className="font-medium text-slate-800 block">{letter.signatoryName}</span>
                        <span className="text-[11px] text-slate-500 block">{letter.signatoryTitle}</span>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            eff === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : eff === 'REVOKED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {eff}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-[11px] text-slate-600 tabular-nums">
                        <div>{letter.downloadCount || 0} PDF downloads</div>
                        <div>{letter.emailNotificationCount || 0} emails sent</div>
                        {letter.lastEmailRecipient && (
                          <div className="text-[10px] text-emerald-700 truncate max-w-[160px]">
                            Last: {letter.lastEmailRecipient}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(letter)}
                            title="Open Studio / Preview / Edit"
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(letter)}
                            title="Download Official A4 PDF"
                            className="p-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          {canEdit && eff !== 'REVOKED' && (
                            <button
                              type="button"
                              onClick={() => openSendEmailDialog(letter)}
                              title="Send Official PDF by Email"
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Mail className="w-3 h-3" />
                              <span>Email PDF</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopyVerifyLink(letter)}
                            title="Copy Public Verification Link"
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>

                          {canEdit && (
                            eff === 'REVOKED' ? (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(letter, 'Active')}
                                title="Reissue / Reactivate"
                                className="p-1.5 rounded-lg border border-emerald-200 hover:bg-emerald-50 text-emerald-700 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevokeTarget(letter);
                                  setRevokeReason('');
                                }}
                                title="Revoke Official Letter"
                                className="p-1.5 rounded-lg border border-amber-200 hover:bg-amber-50 text-amber-700 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(letter)}
                              title="Delete Record"
                              className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 cursor-pointer"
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
        )}
      </div>

      {/* Studio Modal */}
      <RecommendationLetterModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingLetter(null);
        }}
        existingLetter={editingLetter}
        onSaved={() => {
          fetchLetters();
        }}
        onOpenSendEmail={saved => {
          setModalOpen(false);
          openSendEmailDialog(saved);
        }}
      />

      {/* Send Email Modal */}
      {emailModalLetter && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Mail className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-serif font-bold text-sm">Send Official Document by Email</h3>
                  <p className="text-[11px] text-slate-300 font-mono">
                    {emailModalLetter.letterNumber} · {[emailModalLetter.recipientTitle, emailModalLetter.recipientName].filter(Boolean).join(' ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalLetter(null)}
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
                  placeholder="Enter recipient or organization email address"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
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
                  placeholder="Comma-separated CC emails (optional)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Cover Note in Email Body (Optional)
                </label>
                <textarea
                  rows={3}
                  value={emailCustomNote}
                  onChange={e => setEmailCustomNote(e.target.value)}
                  placeholder="Optional personal note to include inside the official email..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachPdf}
                  onChange={e => setAttachPdf(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-900"
                />
                <Paperclip className="w-4 h-4 text-indigo-700 shrink-0" />
                <div>
                  <span className="font-bold text-indigo-950 block">Attach Signed &amp; Stamped Official PDF</span>
                  <span className="text-[11px] text-indigo-800">
                    Attaches the verified A4 PDF document along with online QR verification links.
                  </span>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEmailModalLetter(null)}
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
                  <span>{sendingEmail ? 'Sending Email...' : 'Send Official Email'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revoke Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-xl text-xs">
            <div className="flex items-center gap-2.5 text-amber-800">
              <ShieldCheck className="w-5 h-5" />
              <h3 className="font-serif font-bold text-sm text-slate-900">
                Revoke Letter {revokeTarget.letterNumber}?
              </h3>
            </div>
            <p className="text-slate-600">
              Revoking immediately marks this document as <strong>REVOKED</strong> on the QR verification portal and disables public PDF downloads.
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Revocation Reason</label>
              <input
                type="text"
                value={revokeReason}
                onChange={e => setRevokeReason(e.target.value)}
                placeholder="e.g., Superseded by updated document"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => handleStatusChange(revokeTarget, 'Revoked', revokeReason)}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {updatingStatus ? 'Revoking...' : 'Confirm Revoke'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-xl text-xs">
            <h3 className="font-serif font-bold text-sm text-slate-900">
              Delete Official Letter {deleteTarget.letterNumber}?
            </h3>
            <p className="text-slate-600">
              This permanently removes the record for{' '}
              <strong>{[deleteTarget.recipientTitle, deleteTarget.recipientName].filter(Boolean).join(' ')}</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
