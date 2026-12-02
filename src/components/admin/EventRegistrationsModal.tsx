import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  Download,
  CheckCircle2,
  UserCheck,
  Clock,
  Ban,
  Trash2,
  Eye,
  Users,
  Award,
  Sparkles
} from 'lucide-react';
import {
  EventItem,
  EventRegistration,
  EventRegistrationStatus,
  EventCertificate,
  EventCertificateCategory
} from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import { EventCertificateModal } from '../shared/EventCertificateModal.tsx';

interface EventRegistrationsModalProps {
  event: EventItem;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const STATUS_STYLE: Record<EventRegistrationStatus, string> = {
  Confirmed: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  Waitlisted: 'bg-amber-50 text-amber-800 border-amber-200',
  'Checked In': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200'
};

export const EventRegistrationsModal: React.FC<EventRegistrationsModalProps> = ({
  event,
  onClose,
  onChanged
}) => {
  const { addToast } = useApp();
  const [registrations, setRegistrations] = useState<EventRegistration[]>([]);
  const [certificates, setCertificates] = useState<EventCertificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [inspecting, setInspecting] = useState<EventRegistration | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  // E-Certificate states
  const [activeCertificate, setActiveCertificate] = useState<EventCertificate | null>(null);
  const [issuingCertRegId, setIssuingCertRegId] = useState<string | null>(null);
  const [bulkIssuing, setBulkIssuing] = useState(false);

  const fetchRegistrationsAndCerts = async () => {
    setLoading(true);
    try {
      const [regRes, certRes] = await Promise.all([
        authFetch(`/api/event-registrations?eventId=${encodeURIComponent(event.id)}`),
        authFetch(`/api/admin/event-certificates?eventId=${encodeURIComponent(event.id)}`)
      ]);
      const regData = await regRes.json();
      const certData = await certRes.json();
      if (regRes.ok && Array.isArray(regData)) {
        setRegistrations(regData);
      }
      if (certRes.ok && Array.isArray(certData)) {
        setCertificates(certData);
      }
    } catch {
      addToast('Could not load delegate registrations.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRegistrationsAndCerts();
  }, [event.id]);

  const findCertForReg = (reg: EventRegistration): EventCertificate | undefined => {
    return certificates.find(
      c =>
        (c.registrationId && c.registrationId === reg.id) ||
        (reg.certificateId && c.id === reg.certificateId) ||
        (c.registrationCode &&
          c.registrationCode.toUpperCase() === reg.registrationCode.toUpperCase())
    );
  };

  const handleStatusChange = async (reg: EventRegistration, nextStatus: EventRegistrationStatus) => {
    setSavingId(reg.id);
    try {
      const res = await authFetch(`/api/event-registrations/${reg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Failed to update status.');
      setRegistrations(prev => prev.map(r => (r.id === reg.id ? updated : r)));
      if (inspecting?.id === reg.id) setInspecting(updated);
      addToast(`${reg.fullName} marked as ${nextStatus}.`, 'success');
      await onChanged();
    } catch (err: any) {
      addToast(err.message || 'Status update failed.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleIssueOrViewCertificate = async (reg: EventRegistration) => {
    const existing = findCertForReg(reg);
    if (existing) {
      setActiveCertificate(existing);
      return;
    }

    setIssuingCertRegId(reg.id);
    try {
      const res = await authFetch(`/api/admin/events/${encodeURIComponent(event.id)}/certificates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationId: reg.id,
          certificateType: (event.certificateDefaultType || 'Participation') as EventCertificateCategory,
          roleLabel: event.certificateDefaultRole || 'Official Delegate'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.certificate) {
        throw new Error(data.error || 'Failed to issue E-Certificate.');
      }
      const issuedCert: EventCertificate = data.certificate;
      setCertificates(prev => {
        const exists = prev.some(c => c.id === issuedCert.id);
        return exists ? prev.map(c => (c.id === issuedCert.id ? issuedCert : c)) : [issuedCert, ...prev];
      });
      setRegistrations(prev =>
        prev.map(r =>
          r.id === reg.id
            ? {
                ...r,
                certificateId: issuedCert.id,
                certificateCode: issuedCert.certificateCode,
                certificateStatus: issuedCert.status,
                certificateIssuedAt: issuedCert.issuedAt
              }
            : r
        )
      );
      if (inspecting?.id === reg.id) {
        setInspecting(prev =>
          prev
            ? {
                ...prev,
                certificateId: issuedCert.id,
                certificateCode: issuedCert.certificateCode,
                certificateStatus: issuedCert.status,
                certificateIssuedAt: issuedCert.issuedAt
              }
            : prev
        );
      }
      setActiveCertificate(issuedCert);
      addToast(`E-Certificate ${issuedCert.certificateCode} issued for ${reg.fullName}!`, 'success');
      await onChanged();
    } catch (err: any) {
      addToast(err.message || 'Could not issue E-Certificate.', 'error');
    } finally {
      setIssuingCertRegId(null);
    }
  };

  const handleBulkIssue = async () => {
    const eligibleCount = registrations.filter(
      r => (r.status === 'Confirmed' || r.status === 'Checked In') && !findCertForReg(r)
    ).length;

    if (eligibleCount === 0) {
      addToast('All Confirmed & Checked-In delegates already have E-Certificates issued.', 'info');
      return;
    }

    if (
      !confirm(
        `Issue official NexGen E-Certificates for ${eligibleCount} Confirmed/Checked-In delegate(s) of "${event.title}"?`
      )
    ) {
      return;
    }

    setBulkIssuing(true);
    try {
      const res = await authFetch(
        `/api/admin/events/${encodeURIComponent(event.id)}/certificates/bulk`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eligibleStatuses: ['Confirmed', 'Checked In'],
            certificateType: event.certificateDefaultType || 'Participation',
            roleLabel: event.certificateDefaultRole || 'Official Delegate'
          })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk issuance failed.');
      addToast(
        `Issued ${data.issued?.length || 0} new E-Certificate(s) (${data.alreadyIssuedCount || 0} already issued).`,
        'success'
      );
      await fetchRegistrationsAndCerts();
      await onChanged();
    } catch (err: any) {
      addToast(err.message || 'Bulk E-Certificate issuance failed.', 'error');
    } finally {
      setBulkIssuing(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!inspecting) return;
    setSavingId(inspecting.id);
    try {
      const res = await authFetch(`/api/event-registrations/${inspecting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: noteDraft })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Failed to save notes.');
      setRegistrations(prev => prev.map(r => (r.id === inspecting.id ? updated : r)));
      setInspecting(updated);
      addToast('Coordinator notes saved.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not save notes.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (reg: EventRegistration) => {
    if (!confirm(`Delete registration ${reg.registrationCode} for ${reg.fullName}?`)) return;
    try {
      const res = await authFetch(`/api/event-registrations/${reg.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setRegistrations(prev => prev.filter(r => r.id !== reg.id));
      if (inspecting?.id === reg.id) setInspecting(null);
      addToast('Registration removed.', 'info');
      await onChanged();
    } catch (err: any) {
      addToast(err.message || 'Could not delete registration.', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await authFetch(
        `/api/event-registrations/export/csv?eventId=${encodeURIComponent(event.id)}`
      );
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `delegates-${event.slug || event.id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      addToast('Failed to export delegate CSV.', 'error');
    }
  };

  const filtered = registrations.filter(r => {
    const matchesStatus = statusFilter === 'All' || r.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      r.fullName.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.registrationCode.toLowerCase().includes(q) ||
      (r.certificateCode || '').toLowerCase().includes(q) ||
      (r.phone || '').toLowerCase().includes(q) ||
      (r.organization || '').toLowerCase().includes(q) ||
      (r.city || '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const confirmedCount = registrations.filter(r => r.status === 'Confirmed').length;
  const checkedInCount = registrations.filter(r => r.status === 'Checked In').length;
  const waitlistedCount = registrations.filter(r => r.status === 'Waitlisted').length;
  const certsIssuedCount = certificates.length;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-hidden"
        role="dialog"
        aria-modal="true"
      >
        <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Users className="w-3.5 h-3.5 text-indigo-700" />
                <span>Delegate Registrations &amp; E-Certificates</span>
                <span>·</span>
                <span className="tabular-nums font-semibold text-slate-700">
                  {registrations.length} submission{registrations.length === 1 ? '' : 's'}
                </span>
              </div>
              <h2 className="text-lg font-serif font-bold text-slate-900 truncate mt-0.5">{event.title}</h2>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                disabled={bulkIssuing || registrations.length === 0}
                onClick={handleBulkIssue}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-45 shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{bulkIssuing ? 'Issuing Certificates...' : 'Bulk Issue E-Certificates'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Summary KPI Strip + Filter */}
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-indigo-900 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed: {confirmedCount}
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-800 font-semibold">
                <UserCheck className="w-3.5 h-3.5" /> Checked In: {checkedInCount}
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-800 font-semibold">
                <Clock className="w-3.5 h-3.5" /> Waitlisted: {waitlistedCount}
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-900 font-bold">
                <Award className="w-3.5 h-3.5 text-amber-600" /> E-Certificates: {certsIssuedCount}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search delegate, code, cert ID..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-56"
                />
              </div>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Checked In">Checked In</option>
                <option value="Waitlisted">Waitlisted</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {/* Body Split */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <div className="flex-1 overflow-y-auto">
              {loading ? (
                <div className="p-10 text-center text-xs text-slate-500">Loading registrations...</div>
              ) : filtered.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <Users className="w-10 h-10 text-slate-300 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">No delegate registrations found</p>
                  <p className="text-xs text-slate-500">
                    Submissions made through this event&apos;s public registration form will appear here.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Pass Code</th>
                      <th className="py-2.5 px-4 font-semibold">Delegate</th>
                      <th className="py-2.5 px-4 font-semibold hidden md:table-cell">Contact / Org</th>
                      <th className="py-2.5 px-4 font-semibold">Status</th>
                      <th className="py-2.5 px-4 font-semibold">E-Certificate</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map(reg => {
                      const cert = findCertForReg(reg);
                      return (
                        <tr
                          key={reg.id}
                          onClick={() => {
                            setInspecting(reg);
                            setNoteDraft(reg.notes || '');
                          }}
                          className={`hover:bg-slate-50/90 cursor-pointer ${
                            inspecting?.id === reg.id ? 'bg-indigo-50/60' : ''
                          }`}
                        >
                          <td className="py-3 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {reg.registrationCode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{reg.fullName}</div>
                            <div className="text-[11px] text-slate-500">{reg.email}</div>
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell text-slate-600">
                            <div>{reg.phone || '—'}</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {[reg.organization, reg.city].filter(Boolean).join(' · ') || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                STATUS_STYLE[reg.status]
                              }`}
                            >
                              {reg.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                            {cert ? (
                              <button
                                type="button"
                                onClick={() => setActiveCertificate(cert)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[11px] font-bold cursor-pointer"
                                title="Open & Export E-Certificate"
                              >
                                <Award className="w-3 h-3 text-amber-600" />
                                <span>{cert.certificateCode}</span>
                              </button>
                            ) : reg.status !== 'Cancelled' ? (
                              <button
                                type="button"
                                disabled={issuingCertRegId === reg.id}
                                onClick={() => handleIssueOrViewCertificate(reg)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                              >
                                <Award className="w-3 h-3 text-amber-300" />
                                <span>{issuingCertRegId === reg.id ? 'Issuing...' : 'Issue E-Cert'}</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">N/A</span>
                            )}
                          </td>
                          <td
                            className="py-3 px-4 text-right whitespace-nowrap"
                            onClick={e => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              {reg.status !== 'Checked In' && reg.status !== 'Cancelled' && (
                                <button
                                  type="button"
                                  disabled={savingId === reg.id}
                                  onClick={() => handleStatusChange(reg, 'Checked In')}
                                  className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                                  title="Mark Checked In"
                                >
                                  Check In
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setInspecting(reg);
                                  setNoteDraft(reg.notes || '');
                                }}
                                className="p-1.5 rounded-md text-slate-500 hover:text-indigo-900 hover:bg-slate-100 cursor-pointer"
                                title="Inspect Full Form Answers"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(reg)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Remove Registration"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Right Detail Inspector Drawer */}
            {inspecting && (() => {
              const inspectingCert = findCertForReg(inspecting);
              return (
                <div className="w-full lg:w-88 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50 p-4 overflow-y-auto space-y-4 shrink-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <code className="text-[11px] font-mono font-bold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                        {inspecting.registrationCode}
                      </code>
                      <h4 className="text-sm font-bold text-slate-900 mt-1">{inspecting.fullName}</h4>
                      <p className="text-[11px] text-slate-500">{inspecting.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspecting(null)}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Delegate E-Certificate Action Card */}
                  {inspecting.status !== 'Cancelled' && (
                    <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-950 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-amber-700" />
                          <span>Official E-Certificate</span>
                        </span>
                        {inspectingCert && (
                          <span className="font-mono text-[10px] font-bold text-emerald-800">
                            {inspectingCert.certificateCode}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={issuingCertRegId === inspecting.id}
                        onClick={() => handleIssueOrViewCertificate(inspecting)}
                        className="w-full py-2 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Award className="w-3.5 h-3.5 text-amber-300" />
                        <span>
                          {inspectingCert
                            ? 'Preview, Customize & Export E-Certificate'
                            : issuingCertRegId === inspecting.id
                            ? 'Generating E-Certificate...'
                            : 'Issue Official E-Certificate'}
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-1.5 text-xs">
                    <label className="block font-semibold text-slate-700">Attendance Status</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['Confirmed', 'Checked In', 'Waitlisted', 'Cancelled'] as EventRegistrationStatus[]).map(st => (
                        <button
                          key={st}
                          type="button"
                          disabled={savingId === inspecting.id}
                          onClick={() => handleStatusChange(inspecting, st)}
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            inspecting.status === st
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {st === 'Cancelled' ? (
                            <span className="inline-flex items-center gap-1">
                              <Ban className="w-3 h-3" /> {st}
                            </span>
                          ) : (
                            st
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                    <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Submitted Form Answers
                    </h5>
                    {Object.entries(inspecting.answers || {}).length === 0 ? (
                      <p className="text-xs text-slate-400">No custom answers recorded.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {Object.entries(inspecting.answers).map(([fid, val]) => {
                          const label = inspecting.fieldLabels?.[fid] || fid;
                          const formatted = Array.isArray(val)
                            ? val.join(', ') || '—'
                            : typeof val === 'boolean'
                            ? val
                              ? 'Yes'
                              : 'No'
                            : String(val || '—');
                          return (
                            <div key={fid} className="border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0">
                              <div className="text-[11px] font-medium text-slate-500">{label}</div>
                              <div className="text-slate-900 font-medium break-words mt-0.5">{formatted}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <label className="block font-semibold text-slate-700">Coordinator Notes</label>
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={e => setNoteDraft(e.target.value)}
                      placeholder="Badge number, VIP note, follow-up..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleSaveNotes}
                      disabled={savingId === inspecting.id}
                      className="w-full py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Save Notes
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {activeCertificate && (
        <EventCertificateModal
          certificate={activeCertificate}
          isAdmin={true}
          onClose={() => setActiveCertificate(null)}
          onUpdated={updated => {
            setCertificates(prev => prev.map(c => (c.id === updated.id ? updated : c)));
            setActiveCertificate(updated);
          }}
        />
      )}
    </>
  );
};
