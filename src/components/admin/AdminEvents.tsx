import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Plus,
  Edit2,
  Trash2,
  Calendar,
  MapPin,
  Users,
  Eye,
  EyeOff,
  Sliders,
  ClipboardList,
  Search,
  Download,
  UserCheck,
  X,
  Award,
  Mail,
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  Link2,
  Copy,
  Check,
  ExternalLink
} from 'lucide-react';
import {
  EventItem,
  EventRegistration,
  EventRegistrationStatus,
  EventCertificate,
  EventCertificateCategory
} from '../../types.ts';
import { ImageUploader } from '../common/ImageUploader.tsx';
import { buildAutoImageAlt } from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';
import { resolveEventRegistrationForm } from '../../lib/eventFormDefaults.ts';
import { RichTextEditor } from '../shared/RichTextEditor.tsx';
import { stripRichTextToPlain } from '../../lib/richText.ts';
import { EventFormDesignerModal } from './EventFormDesignerModal.tsx';
import { EventRegistrationsModal } from './EventRegistrationsModal.tsx';
import { EventCertificateModal } from '../shared/EventCertificateModal.tsx';
import { GuestSignatureInput } from '../shared/GuestSignatureInput.tsx';

const REG_STATUS_BADGE: Record<EventRegistrationStatus, string> = {
  Confirmed: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  'Checked In': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Waitlisted: 'bg-amber-50 text-amber-800 border-amber-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200'
};

export const AdminEvents: React.FC = () => {
  const { events, refreshData, addToast } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'events' | 'registrations' | 'certificates'>('events');
  const [editingEvent, setEditingEvent] = useState<Partial<EventItem> | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [designingEvent, setDesigningEvent] = useState<EventItem | null>(null);
  const [registrationsEvent, setRegistrationsEvent] = useState<EventItem | null>(null);
  const [copiedFormEventId, setCopiedFormEventId] = useState<string | null>(null);

  const handleCopyEventFormLink = (evt: EventItem) => {
    const origin = window.location.origin;
    const link = `${origin}/events/${evt.slug || evt.id}/form`;
    navigator.clipboard.writeText(link);
    setCopiedFormEventId(evt.id);
    addToast(`Copied direct event form link: ${link}`, 'success');
    setTimeout(() => setCopiedFormEventId(null), 2500);
  };

  // Cross-event registrations ledger state
  const [allRegistrations, setAllRegistrations] = useState<EventRegistration[]>([]);
  const [loadingRegs, setLoadingRegs] = useState(false);
  const [regSearch, setRegSearch] = useState('');
  const [regEventFilter, setRegEventFilter] = useState('All');
  const [regStatusFilter, setRegStatusFilter] = useState('All');
  const [inspectingReg, setInspectingReg] = useState<EventRegistration | null>(null);

  // E-Certificates ledger state
  const [allCertificates, setAllCertificates] = useState<EventCertificate[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(false);
  const [certSearch, setCertSearch] = useState('');
  const [certEventFilter, setCertEventFilter] = useState('All');
  const [certStatusFilter, setCertStatusFilter] = useState('All');
  const [activeCertificate, setActiveCertificate] = useState<EventCertificate | null>(null);
  const [issuingForRegId, setIssuingForRegId] = useState<string | null>(null);
  const [isManualCertOpen, setIsManualCertOpen] = useState(false);
  const [manualCertSaving, setManualCertSaving] = useState(false);
  const [bulkIssuingEvent, setBulkIssuingEvent] = useState(false);
  const [applyingCoSignatory, setApplyingCoSignatory] = useState(false);
  const [manualCertDraft, setManualCertDraft] = useState({
    eventId: '',
    recipientName: '',
    recipientEmail: '',
    organization: '',
    city: '',
    certificateType: 'Participation' as EventCertificateCategory,
    roleLabel: 'Official Delegate',
    citationText: '',
    coSignatoryName: '',
    coSignatoryTitle: '',
    coSignatorySignatureUrl: ''
  });

  const fetchAllRegistrations = async () => {
    setLoadingRegs(true);
    try {
      const res = await authFetch('/api/event-registrations');
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setAllRegistrations(data);
      }
    } catch {
      addToast('Could not load event registrations.', 'error');
    } finally {
      setLoadingRegs(false);
    }
  };

  const fetchAllCertificates = async () => {
    setLoadingCerts(true);
    try {
      const res = await authFetch('/api/admin/event-certificates');
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setAllCertificates(data);
      }
    } catch {
      addToast('Could not load event E-Certificates.', 'error');
    } finally {
      setLoadingCerts(false);
    }
  };

  useEffect(() => {
    fetchAllRegistrations();
    fetchAllCertificates();
  }, []);

  const openNewEventModal = () => {
    setEditingEvent({
      title: '',
      category: 'Summit',
      date: new Date().toISOString().split('T')[0],
      time: '10:00 AM - 4:00 PM',
      location: 'Central Civic Auditorium',
      description: '',
      image: '',
      coverImage: '',
      capacity: 150,
      registeredCount: 0,
      showCapacity: true,
      waitlistEnabled: false,
      autoIssueCertificate: false,
      certificateDefaultType: 'Participation',
      certificateDefaultRole: 'Official Delegate',
      certificateGuestSpeakerName: '',
      certificateGuestSpeakerTitle: '',
      certificateGuestSpeakerSignatureUrl: '',
      status: 'Upcoming'
    });
    setIsModalOpen(true);
  };

  const openEditModal = (evt: EventItem) => {
    setEditingEvent({
      ...evt,
      capacity: evt.capacity ?? 0,
      registeredCount: evt.registeredCount ?? 0,
      showCapacity: evt.showCapacity !== false,
      waitlistEnabled: Boolean(evt.waitlistEnabled),
      autoIssueCertificate: Boolean(evt.autoIssueCertificate),
      certificateDefaultType: evt.certificateDefaultType || 'Participation',
      certificateDefaultRole: evt.certificateDefaultRole || 'Official Delegate',
      certificateGuestSpeakerName: evt.certificateGuestSpeakerName || '',
      certificateGuestSpeakerTitle: evt.certificateGuestSpeakerTitle || '',
      certificateGuestSpeakerSignatureUrl: evt.certificateGuestSpeakerSignatureUrl || ''
    });
    setIsModalOpen(true);
  };

  const handleApplyGuestSignatoryToExisting = async () => {
    if (!editingEvent?.id) return;
    setApplyingCoSignatory(true);
    try {
      const res = await authFetch(
        `/api/admin/events/${encodeURIComponent(editingEvent.id)}/certificates/apply-co-signatory`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            coSignatoryName: (editingEvent.certificateGuestSpeakerName || '').trim(),
            coSignatoryTitle: (editingEvent.certificateGuestSpeakerTitle || '').trim(),
            coSignatorySignatureUrl: (editingEvent.certificateGuestSpeakerSignatureUrl || '').trim(),
            saveAsEventDefault: true
          })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update existing certificates.');
      addToast(
        `Updated ${data.updatedCount || 0} existing certificate(s) for this event.`,
        'success'
      );
      await Promise.all([fetchAllCertificates(), refreshData()]);
    } catch (err: any) {
      addToast(err.message || 'Could not sync guest speaker signature.', 'error');
    } finally {
      setApplyingCoSignatory(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !editingEvent.title?.trim() || !editingEvent.location?.trim()) {
      addToast('Please fill out required event title and venue.', 'error');
      return;
    }

    const cap = Math.max(0, Math.floor(Number(editingEvent.capacity) || 0));
    const reg = Math.max(0, Math.floor(Number(editingEvent.registeredCount) || 0));

    setSaving(true);
    try {
      const resolvedImg = (editingEvent.image || editingEvent.coverImage || '').trim();
      const payload: Partial<EventItem> = {
        ...editingEvent,
        title: editingEvent.title.trim(),
        location: editingEvent.location.trim(),
        coverImage: resolvedImg,
        image: resolvedImg,
        capacity: cap,
        registeredCount: reg,
        showCapacity: editingEvent.showCapacity !== false,
        waitlistEnabled: Boolean(editingEvent.waitlistEnabled),
        autoIssueCertificate: Boolean(editingEvent.autoIssueCertificate),
        certificateDefaultType: editingEvent.certificateDefaultType || 'Participation',
        certificateDefaultRole: editingEvent.certificateDefaultRole || 'Official Delegate',
        certificateGuestSpeakerName: (editingEvent.certificateGuestSpeakerName || '').trim(),
        certificateGuestSpeakerTitle: (editingEvent.certificateGuestSpeakerTitle || '').trim(),
        certificateGuestSpeakerSignatureUrl: (editingEvent.certificateGuestSpeakerSignatureUrl || '').trim()
      };

      const isNew = !editingEvent.id;
      const url = isNew ? '/api/events' : `/api/events/${editingEvent.id}`;
      const method = isNew ? 'POST' : 'PUT';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save event');

      addToast(isNew ? 'Event created successfully!' : 'Event & capacity updated successfully!', 'success');
      setIsModalOpen(false);
      setEditingEvent(null);
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Error saving event', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAdjustSeats = async (evt: EventItem, delta: number) => {
    const nextReg = Math.max(0, (evt.registeredCount || 0) + delta);
    try {
      const res = await authFetch(`/api/events/${evt.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registeredCount: nextReg })
      });
      if (!res.ok) throw new Error('Failed to adjust registered seats');
      addToast(`Updated registered delegates for "${evt.title}" to ${nextReg}`, 'success');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Could not update seat count', 'error');
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Are you sure you want to delete event "${title}"?`)) return;

    try {
      const res = await authFetch(`/api/events/${id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Deletion failed');

      addToast('Event deleted', 'info');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Error deleting event', 'error');
    }
  };

  const handleUpdateRegStatus = async (reg: EventRegistration, nextStatus: EventRegistrationStatus) => {
    try {
      const res = await authFetch(`/api/event-registrations/${reg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Failed to update registration');
      setAllRegistrations(prev => prev.map(r => (r.id === reg.id ? updated : r)));
      if (inspectingReg?.id === reg.id) setInspectingReg(updated);
      addToast(`Marked ${reg.fullName} as ${nextStatus}.`, 'success');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Could not update status', 'error');
    }
  };

  const handleDeleteReg = async (reg: EventRegistration) => {
    if (!confirm(`Delete registration ${reg.registrationCode} (${reg.fullName})?`)) return;
    try {
      const res = await authFetch(`/api/event-registrations/${reg.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setAllRegistrations(prev => prev.filter(r => r.id !== reg.id));
      if (inspectingReg?.id === reg.id) setInspectingReg(null);
      addToast('Registration deleted', 'info');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Could not delete registration', 'error');
    }
  };

  const handleExportAllRegistrationsCsv = async () => {
    try {
      const query = regEventFilter !== 'All' ? `?eventId=${encodeURIComponent(regEventFilter)}` : '';
      const res = await authFetch(`/api/event-registrations/export/csv${query}`);
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nexgen-event-registrations.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      addToast('Could not export registrations CSV.', 'error');
    }
  };

  const handleIssueOrOpenCertForReg = async (reg: EventRegistration) => {
    const existing = allCertificates.find(
      c =>
        (c.registrationId && c.registrationId === reg.id) ||
        (reg.certificateId && c.id === reg.certificateId)
    );
    if (existing) {
      setActiveCertificate(existing);
      return;
    }

    setIssuingForRegId(reg.id);
    try {
      const res = await authFetch(`/api/admin/events/${encodeURIComponent(reg.eventId)}/certificates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationId: reg.id })
      });
      const data = await res.json();
      if (!res.ok || !data.certificate) throw new Error(data.error || 'Could not issue E-Certificate.');
      const cert: EventCertificate = data.certificate;
      setAllCertificates(prev => [cert, ...prev.filter(c => c.id !== cert.id)]);
      setAllRegistrations(prev =>
        prev.map(r =>
          r.id === reg.id
            ? {
                ...r,
                certificateId: cert.id,
                certificateCode: cert.certificateCode,
                certificateStatus: cert.status,
                certificateIssuedAt: cert.issuedAt
              }
            : r
        )
      );
      setActiveCertificate(cert);
      addToast(`Issued E-Certificate ${cert.certificateCode} for ${reg.fullName}.`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not issue E-Certificate.', 'error');
    } finally {
      setIssuingForRegId(null);
    }
  };

  const handleBulkIssueForSelectedEvent = async () => {
    if (certEventFilter === 'All') {
      addToast('Please select a specific event in the filter dropdown first to bulk-issue.', 'info');
      return;
    }
    const targetEvt = events.find(e => e.id === certEventFilter);
    if (
      !confirm(
        `Issue official E-Certificates to all Confirmed & Checked-In delegates of "${targetEvt?.title || 'this event'}"?`
      )
    ) {
      return;
    }
    setBulkIssuingEvent(true);
    try {
      const res = await authFetch(`/api/admin/events/${encodeURIComponent(certEventFilter)}/certificates/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eligibleStatuses: ['Confirmed', 'Checked In'],
          certificateType: targetEvt?.certificateDefaultType || 'Participation',
          roleLabel: targetEvt?.certificateDefaultRole || 'Official Delegate'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk issuance failed.');
      addToast(
        `Issued ${data.issued?.length || 0} new E-Certificate(s) (${data.alreadyIssuedCount || 0} already issued).`,
        'success'
      );
      await Promise.all([fetchAllCertificates(), fetchAllRegistrations()]);
    } catch (err: any) {
      addToast(err.message || 'Bulk issuance failed.', 'error');
    } finally {
      setBulkIssuingEvent(false);
    }
  };

  const handleCreateManualCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEventId = manualCertDraft.eventId || events[0]?.id;
    if (!targetEventId || !manualCertDraft.recipientName.trim()) {
      addToast('Select an event and enter recipient full name.', 'error');
      return;
    }
    setManualCertSaving(true);
    try {
      const res = await authFetch(`/api/admin/events/${encodeURIComponent(targetEventId)}/certificates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(manualCertDraft)
      });
      const data = await res.json();
      if (!res.ok || !data.certificate) throw new Error(data.error || 'Failed to create E-Certificate.');
      setAllCertificates(prev => [data.certificate, ...prev]);
      setIsManualCertOpen(false);
      setActiveCertificate(data.certificate);
      addToast(`E-Certificate ${data.certificate.certificateCode} created!`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Could not create certificate.', 'error');
    } finally {
      setManualCertSaving(false);
    }
  };

  const handleToggleCertStatus = async (cert: EventCertificate) => {
    const nextStatus = cert.status === 'Active' ? 'Revoked' : 'Active';
    const reason =
      nextStatus === 'Revoked'
        ? prompt(`Enter optional reason for revoking ${cert.certificateCode}:`, 'Revoked by administrator') ??
          undefined
        : undefined;
    if (nextStatus === 'Revoked' && reason === undefined) return;
    try {
      const res = await authFetch(`/api/admin/event-certificates/${encodeURIComponent(cert.id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, reason })
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Status change failed.');
      setAllCertificates(prev => prev.map(c => (c.id === cert.id ? updated : c)));
      addToast(`Certificate ${cert.certificateCode} marked ${nextStatus}.`, 'info');
    } catch (err: any) {
      addToast(err.message || 'Could not update status.', 'error');
    }
  };

  const handleDeleteCert = async (cert: EventCertificate) => {
    if (!confirm(`Delete E-Certificate ${cert.certificateCode} for ${cert.recipientName}?`)) return;
    try {
      const res = await authFetch(`/api/admin/event-certificates/${encodeURIComponent(cert.id)}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Delete failed');
      setAllCertificates(prev => prev.filter(c => c.id !== cert.id));
      await fetchAllRegistrations();
      addToast('E-Certificate deleted.', 'info');
    } catch (err: any) {
      addToast(err.message || 'Could not delete E-Certificate.', 'error');
    }
  };

  const handleSendCertEmail = async (cert: EventCertificate) => {
    if (!cert.recipientEmail) {
      addToast('No email on file — open Preview & Customize to add recipient email.', 'error');
      setActiveCertificate(cert);
      return;
    }
    try {
      const res = await authFetch(`/api/admin/event-certificates/${encodeURIComponent(cert.id)}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cert.recipientEmail })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Email delivery failed.');
      if (data.certificate) {
        setAllCertificates(prev => prev.map(c => (c.id === cert.id ? data.certificate : c)));
      }
      addToast(`E-Certificate emailed to ${cert.recipientEmail}.`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Failed to email E-Certificate.', 'error');
    }
  };

  const filteredRegistrations = allRegistrations.filter(r => {
    const matchesEvent = regEventFilter === 'All' || r.eventId === regEventFilter;
    const matchesStatus = regStatusFilter === 'All' || r.status === regStatusFilter;
    const q = regSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      r.fullName.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.registrationCode.toLowerCase().includes(q) ||
      r.eventTitle.toLowerCase().includes(q) ||
      (r.phone || '').toLowerCase().includes(q) ||
      (r.organization || '').toLowerCase().includes(q);
    return matchesEvent && matchesStatus && matchesSearch;
  });

  const filteredCertificates = allCertificates.filter(c => {
    const matchesEvent = certEventFilter === 'All' || c.eventId === certEventFilter;
    const matchesStatus = certStatusFilter === 'All' || c.status === certStatusFilter;
    const q = certSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.recipientName.toLowerCase().includes(q) ||
      c.certificateCode.toLowerCase().includes(q) ||
      (c.registrationCode || '').toLowerCase().includes(q) ||
      (c.recipientEmail || '').toLowerCase().includes(q) ||
      c.eventTitle.toLowerCase().includes(q) ||
      c.roleLabel.toLowerCase().includes(q);
    return matchesEvent && matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Events, Registration Forms &amp; E-Certificates
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Design custom delegate forms, manage seat capacities, inspect rosters, and issue official Event E-Certificates.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 border border-slate-200 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveSubTab('events')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSubTab === 'events' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Events &amp; Form Designer ({events.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('registrations');
                fetchAllRegistrations();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeSubTab === 'registrations' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Registrations ({allRegistrations.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('certificates');
                fetchAllCertificates();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeSubTab === 'certificates' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-amber-600" />
              <span>E-Certificates ({allCertificates.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openNewEventModal}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>Create New Event</span>
          </button>
        </div>
      </div>

      {activeSubTab === 'events' ? (
        <MasonryGrid
          items={events}
          getKey={evt => evt.id}
          gapClass="gap-6"
          estimateWeight={evt => ((evt.coverImage || evt.image || '').trim() ? 2.1 : 1)}
          renderItem={evt => {
            const cap = Number(evt.capacity || 0);
            const reg = Number(evt.registeredCount || 0);
            const isFull = cap > 0 && reg >= cap;
            const rawImg = (evt.coverImage || evt.image || '').trim();
            const evtImgSrc = rawImg ? (rawImg.startsWith('uploads/') ? `/${rawImg}` : rawImg) : null;
            const resolvedForm = resolveEventRegistrationForm(evt);
            const hasCustomForm = Boolean(evt.registrationForm?.fields?.length);
            const submissionCount = allRegistrations.filter(r => r.eventId === evt.id).length;

            return (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col">
                {evtImgSrc && (
                  <div className="w-full bg-slate-100 relative overflow-hidden flex items-center justify-center">
                    <img
                      src={evtImgSrc}
                      alt={buildAutoImageAlt({
                        type: 'event',
                        customAlt: evt.imageAlt,
                        title: evt.title,
                        category: evt.category,
                        location: evt.location
                      })}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={e => {
                        const container = e.currentTarget.parentElement;
                        if (container) container.style.display = 'none';
                      }}
                      className="w-full h-auto block object-contain"
                    />
                  </div>
                )}
                <div className="p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-indigo-950">
                        {evt.category} · {evt.status}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px]">
                        {evt.showCapacity !== false ? (
                          <>
                            <Eye className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Capacity Public</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                            <span>Capacity Hidden</span>
                          </>
                        )}
                      </span>
                    </div>

                    <h3 className="font-serif font-bold text-base text-slate-900 leading-snug">
                      {evt.title}
                    </h3>

                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed whitespace-pre-line">
                      {stripRichTextToPlain(evt.description)}
                    </p>

                    <div className="space-y-1.5 text-xs text-slate-500 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{evt.date} · {evt.time}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{evt.location}</span>
                      </div>
                    </div>

                    {/* Registration Form Status Summary */}
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 font-medium">
                        {hasCustomForm ? 'Custom Form' : 'Standard Form'} ·{' '}
                        <strong className="text-slate-900 tabular-nums">{resolvedForm.fields.length} fields</strong>
                      </span>
                      <span
                        className={`font-semibold ${
                          resolvedForm.enabled !== false ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {resolvedForm.enabled !== false ? 'Accepting Signups' : 'Paused'}
                      </span>
                    </div>

                    {/* Capacity Controls */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <Users className="w-3.5 h-3.5 text-indigo-700" />
                          <span>Capacity:</span>
                        </span>
                        <span className="tabular-nums font-semibold text-slate-800">
                          {cap > 0 ? `${cap} seats (${reg} registered)` : `Open Seating (${reg} registered)`}
                        </span>
                      </div>

                      {cap > 0 && (
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="tabular-nums">
                            {isFull
                              ? evt.waitlistEnabled
                                ? 'Full · Waitlist Open'
                                : 'Full'
                              : 'Seats Available'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleQuickAdjustSeats(evt, -1)}
                              disabled={reg <= 0}
                              className="px-2 py-0.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                              title="Decrease registered seat count by 1"
                            >
                              -1
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickAdjustSeats(evt, 1)}
                              className="px-2 py-0.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                              title="Add 1 manual/offline delegate seat"
                            >
                              +1
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setDesigningEvent(evt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border border-indigo-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Sliders className="w-3.5 h-3.5 shrink-0" />
                        <span>Design Form</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyEventFormLink(evt)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          copiedFormEventId === evt.id
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 border-indigo-200'
                        }`}
                        title="Copy direct link for users to open this event's registration form directly"
                      >
                        {copiedFormEventId === evt.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Link Copied!</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            <span>Form Link</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegistrationsEvent(evt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap tabular-nums"
                      >
                        <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                        <span>Roster ({submissionCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCertEventFilter(evt.id);
                          setActiveSubTab('certificates');
                          fetchAllCertificates();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap tabular-nums"
                      >
                        <Award className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Certs ({allCertificates.filter(c => c.eventId === evt.id).length})</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 ml-auto">
                      <button
                        type="button"
                        onClick={() => openEditModal(evt)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-950 hover:bg-slate-100 transition-colors cursor-pointer"
                        title="Edit Event Details & Capacity"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(evt.id, evt.title)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Delete Event"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          }}
        />
      ) : activeSubTab === 'registrations' ? (
        /* All Delegate Registrations Cross-Event Ledger */
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={regSearch}
                  onChange={e => setRegSearch(e.target.value)}
                  placeholder="Search delegate name, email, pass code..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-64"
                />
              </div>

              <select
                value={regEventFilter}
                onChange={e => setRegEventFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs max-w-[220px]"
              >
                <option value="All">All Events</option>
                {events.map(ev => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>

              <select
                value={regStatusFilter}
                onChange={e => setRegStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Checked In">Checked In</option>
                <option value="Waitlisted">Waitlisted</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportAllRegistrationsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {loadingRegs ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading delegate registrations...</div>
          ) : filteredRegistrations.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <ClipboardList className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No registrations match your filter</p>
              <p className="text-xs text-slate-500">
                Delegate submissions across all event registration forms appear here with full answers.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Pass Code</th>
                    <th className="py-2.5 px-4 font-semibold">Delegate</th>
                    <th className="py-2.5 px-4 font-semibold">Event</th>
                    <th className="py-2.5 px-4 font-semibold hidden md:table-cell">Contact / Org</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRegistrations.map(reg => (
                    <tr
                      key={reg.id}
                      onClick={() => setInspectingReg(reg)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {reg.registrationCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{reg.fullName}</div>
                        <div className="text-[11px] text-slate-500">{reg.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 max-w-[200px] truncate">{reg.eventTitle}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(reg.createdAt).toLocaleDateString()}
                        </div>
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
                            REG_STATUS_BADGE[reg.status]
                          }`}
                        >
                          {reg.status}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {reg.status !== 'Cancelled' && (
                            <button
                              type="button"
                              disabled={issuingForRegId === reg.id}
                              onClick={() => handleIssueOrOpenCertForReg(reg)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                                reg.certificateCode
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
                                  : 'bg-indigo-950 hover:bg-indigo-900 text-white'
                              }`}
                              title={reg.certificateCode ? 'View / Export E-Certificate' : 'Issue Official E-Certificate'}
                            >
                              <Award className="w-3 h-3 text-amber-400" />
                              <span>
                                {reg.certificateCode
                                  ? reg.certificateCode
                                  : issuingForRegId === reg.id
                                  ? 'Issuing...'
                                  : 'E-Cert'}
                              </span>
                            </button>
                          )}
                          {reg.status !== 'Checked In' && reg.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateRegStatus(reg, 'Checked In')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <UserCheck className="w-3 h-3" /> Check In
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setInspectingReg(reg)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-indigo-950 hover:bg-slate-100 cursor-pointer"
                            title="View Full Answers"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReg(reg)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete Registration"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Event E-Certificates Registry Sub-Tab */
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={certSearch}
                  onChange={e => setCertSearch(e.target.value)}
                  placeholder="Search recipient, serial ID, role..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-60"
                />
              </div>

              <select
                value={certEventFilter}
                onChange={e => setCertEventFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs max-w-[240px]"
              >
                <option value="All">All Events</option>
                {events.map(ev => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>

              <select
                value={certStatusFilter}
                onChange={e => setCertStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Revoked">Revoked</option>
              </select>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={bulkIssuingEvent || certEventFilter === 'All'}
                onClick={handleBulkIssueForSelectedEvent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                title="Select an event in filter first to bulk-issue certificates for its Confirmed & Checked-In delegates"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{bulkIssuingEvent ? 'Bulk Issuing...' : 'Bulk Issue Selected Event'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const defaultEvtId = certEventFilter !== 'All' ? certEventFilter : events[0]?.id || '';
                  const targetEvt = events.find(ev => ev.id === defaultEvtId);
                  setManualCertDraft({
                    eventId: defaultEvtId,
                    recipientName: '',
                    recipientEmail: '',
                    organization: '',
                    city: '',
                    certificateType: targetEvt?.certificateDefaultType || 'Participation',
                    roleLabel: targetEvt?.certificateDefaultRole || 'Official Delegate',
                    citationText: '',
                    coSignatoryName: targetEvt?.certificateGuestSpeakerName || '',
                    coSignatoryTitle: targetEvt?.certificateGuestSpeakerTitle || '',
                    coSignatorySignatureUrl: targetEvt?.certificateGuestSpeakerSignatureUrl || ''
                  });
                  setIsManualCertOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-amber-300" />
                <span>Issue Custom E-Certificate</span>
              </button>
            </div>
          </div>

          {loadingCerts ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading Event E-Certificates...</div>
          ) : filteredCertificates.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Award className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No Event E-Certificates Issued Yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Open any event&apos;s Roster to issue E-Certificates for joined delegates, select an event above to bulk-issue, or issue a custom certificate for any participant.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Serial Code</th>
                    <th className="py-2.5 px-4 font-semibold">Recipient</th>
                    <th className="py-2.5 px-4 font-semibold">Event</th>
                    <th className="py-2.5 px-4 font-semibold hidden md:table-cell">Type &amp; Role</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCertificates.map(cert => (
                    <tr
                      key={cert.id}
                      onClick={() => setActiveCertificate(cert)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-indigo-950 whitespace-nowrap">
                        {cert.certificateCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{cert.recipientName}</div>
                        <div className="text-[11px] text-slate-500">{cert.recipientEmail || 'No email'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 max-w-[220px] truncate">{cert.eventTitle}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(cert.issuedAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-slate-700">
                        <div className="font-semibold">Certificate of {cert.certificateType}</div>
                        <div className="text-[11px] text-slate-500">{cert.roleLabel}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            cert.status === 'Active'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {cert.status === 'Active' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : (
                            <ShieldAlert className="w-3 h-3" />
                          )}
                          {cert.status}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setActiveCertificate(cert)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-bold cursor-pointer"
                            title="Preview, Customize & Download PNG/PDF"
                          >
                            <Award className="w-3 h-3" />
                            <span>View / Export</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendCertEmail(cert)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-indigo-900 hover:bg-slate-100 cursor-pointer"
                            title="Email E-Certificate to Participant"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCertStatus(cert)}
                            className="px-2 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                          >
                            {cert.status === 'Active' ? 'Revoke' : 'Reinstate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCert(cert)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete E-Certificate"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Inspect Single Registration Answers Modal */}
      {inspectingReg && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectingReg(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <code className="font-mono text-[11px] font-bold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                  {inspectingReg.registrationCode}
                </code>
                <h3 className="font-serif font-bold text-lg text-slate-900 mt-1">{inspectingReg.fullName}</h3>
                <p className="text-xs text-slate-500">{inspectingReg.eventTitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingReg(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['Confirmed', 'Checked In', 'Waitlisted', 'Cancelled'] as EventRegistrationStatus[]).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleUpdateRegStatus(inspectingReg, st)}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                    inspectingReg.status === st
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
              {Object.entries(inspectingReg.answers || {}).map(([fid, val]) => (
                <div key={fid} className="border-b border-slate-200/70 pb-2 last:border-b-0 last:pb-0">
                  <div className="text-[11px] font-medium text-slate-500">
                    {inspectingReg.fieldLabels?.[fid] || fid}
                  </div>
                  <div className="text-slate-900 font-semibold mt-0.5 break-words">
                    {Array.isArray(val)
                      ? val.join(', ') || '—'
                      : typeof val === 'boolean'
                      ? val
                        ? 'Yes'
                        : 'No'
                      : String(val || '—')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Event Details & Capacity Edit Modal */}
      {isModalOpen && editingEvent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-serif font-bold text-xl text-slate-900">
                {editingEvent.id ? 'Edit Event & Seat Capacity' : 'Create New Event'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingEvent.id && (
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-3 text-xs">
                <span className="text-indigo-950 font-medium">
                  Want to customize questions on this event&apos;s signup form?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = events.find(ev => ev.id === editingEvent.id);
                    if (target) {
                      setIsModalOpen(false);
                      setDesigningEvent(target);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950 text-white font-semibold hover:bg-indigo-900 cursor-pointer shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Open Form Designer</span>
                </button>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={editingEvent.title || ''}
                  onChange={e => setEditingEvent({ ...editingEvent, title: e.target.value })}
                  placeholder="e.g. Annual Youth Leadership Summit"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={editingEvent.category || 'Summit'}
                    onChange={e => setEditingEvent({ ...editingEvent, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Summit">Summit</option>
                    <option value="Workshop">Workshop</option>
                    <option value="Conference">Conference</option>
                    <option value="Webinar">Webinar</option>
                    <option value="Field Outreach">Field Outreach</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={editingEvent.status || 'Upcoming'}
                    onChange={e => setEditingEvent({ ...editingEvent, status: e.target.value as EventItem['status'] })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Upcoming">Upcoming</option>
                    <option value="Past">Past</option>
                    <option value="Draft">Draft</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  {(() => {
                    const currentDateVal = (editingEvent.date || '').trim();
                    const isEveryDay = currentDateVal === 'Every Day';
                    const isWeekly = !isEveryDay && /^Every\b/i.test(currentDateVal);
                    const dateMode = isEveryDay ? 'Every Day' : isWeekly ? 'Every Week' : '__specific__';
                    const weekdays = [
                      'Monday',
                      'Tuesday',
                      'Wednesday',
                      'Thursday',
                      'Friday',
                      'Saturday',
                      'Sunday'
                    ] as const;
                    const selectedDays = isWeekly
                      ? weekdays.filter(day => new RegExp(`\\b${day}\\b`, 'i').test(currentDateVal))
                      : [];

                    const formatWeeklySchedule = (days: string[]): string => {
                      if (days.length === 0) return 'Every Week';
                      if (days.length === 1) return `Every ${days[0]}`;
                      if (days.length === 2) return `Every ${days[0]} & ${days[1]}`;
                      return `Every ${days.slice(0, -1).join(', ')} & ${days[days.length - 1]}`;
                    };

                    return (
                      <div className="space-y-2">
                        <select
                          value={dateMode}
                          onChange={e => {
                            const val = e.target.value;
                            if (val === 'Every Day') {
                              setEditingEvent({ ...editingEvent, date: 'Every Day' });
                            } else if (val === 'Every Week') {
                              setEditingEvent({
                                ...editingEvent,
                                date: isWeekly && currentDateVal ? currentDateVal : 'Every Week'
                              });
                            } else {
                              setEditingEvent({
                                ...editingEvent,
                                date:
                                  !isEveryDay && !isWeekly && currentDateVal
                                    ? currentDateVal
                                    : new Date().toISOString().split('T')[0]
                              });
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                        >
                          <option value="__specific__">Specific Date</option>
                          <option value="Every Day">Every Day</option>
                          <option value="Every Week">Every Week (Select Day)</option>
                        </select>

                        {dateMode === '__specific__' && (
                          <input
                            type="date"
                            value={currentDateVal}
                            onChange={e => setEditingEvent({ ...editingEvent, date: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300"
                          />
                        )}

                        {dateMode === 'Every Week' && (
                          <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                            <div className="flex flex-wrap gap-1.5">
                              {weekdays.map(day => {
                                const active = selectedDays.includes(day);
                                return (
                                  <button
                                    key={day}
                                    type="button"
                                    onClick={() => {
                                      const nextDays = active
                                        ? selectedDays.filter(d => d !== day)
                                        : weekdays.filter(d => selectedDays.includes(d) || d === day);
                                      setEditingEvent({
                                        ...editingEvent,
                                        date: formatWeeklySchedule(nextDays)
                                      });
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-indigo-950 border-indigo-950 text-white'
                                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {day.slice(0, 3)}
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[11px] text-slate-600">
                              Schedule: <strong className="text-indigo-950">{currentDateVal || 'Every Week'}</strong>
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Time</label>
                  <input
                    type="text"
                    value={editingEvent.time || ''}
                    onChange={e => setEditingEvent({ ...editingEvent, time: e.target.value })}
                    placeholder="e.g. 10:00 AM - 4:00 PM"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Location / Venue *</label>
                <input
                  type="text"
                  required
                  value={editingEvent.location || ''}
                  onChange={e => setEditingEvent({ ...editingEvent, location: e.target.value })}
                  placeholder="e.g. City Conference Hall or Virtual Link"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              {/* Delegate Capacity Management Block */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-indigo-800" />
                    <span>Delegate Capacity &amp; Seat Controls</span>
                  </span>
                  <span className="text-[11px] text-slate-500">Set 0 for Unlimited</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Maximum Seat Capacity
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={editingEvent.capacity ?? 0}
                      onChange={e =>
                        setEditingEvent({
                          ...editingEvent,
                          capacity: Math.max(0, Number(e.target.value) || 0)
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Registered Delegates Count
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={editingEvent.registeredCount ?? 0}
                      onChange={e =>
                        setEditingEvent({
                          ...editingEvent,
                          registeredCount: Math.max(0, Number(e.target.value) || 0)
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingEvent.showCapacity !== false}
                      onChange={e => setEditingEvent({ ...editingEvent, showCapacity: e.target.checked })}
                      className="w-4 h-4 rounded text-indigo-950"
                    />
                    <span className="font-medium text-slate-700">Show Capacity &amp; Remaining Seats Publicly</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingEvent.waitlistEnabled)}
                      onChange={e => setEditingEvent({ ...editingEvent, waitlistEnabled: e.target.checked })}
                      className="w-4 h-4 rounded text-indigo-950"
                    />
                    <span className="font-medium text-slate-700">Allow Waitlist When Full</span>
                  </label>
                </div>
              </div>

              {/* E-Certificate Issuance & Automation Settings */}
              <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-950 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-600" />
                    <span>Official E-Certificate Settings</span>
                  </span>
                </div>

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingEvent.autoIssueCertificate)}
                    onChange={e =>
                      setEditingEvent({ ...editingEvent, autoIssueCertificate: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 rounded text-indigo-950"
                  />
                  <span className="text-xs text-slate-700 leading-snug">
                    <strong className="text-slate-900">Auto-issue E-Certificate upon registration</strong>
                    <span className="block text-[11px] text-slate-500">
                      When enabled, confirmed participants immediately receive their downloadable E-Certificate right after registering.
                    </span>
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default Certificate Type</label>
                    <select
                      value={editingEvent.certificateDefaultType || 'Participation'}
                      onChange={e =>
                        setEditingEvent({
                          ...editingEvent,
                          certificateDefaultType: e.target.value as EventCertificateCategory
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    >
                      <option value="Participation">Certificate of Participation</option>
                      <option value="Leadership">Certificate of Leadership</option>
                      <option value="Achievement">Certificate of Achievement</option>
                      <option value="Appreciation">Certificate of Appreciation</option>
                      <option value="Speaker">Certificate of Speaking</option>
                      <option value="Organizer">Certificate of Organization</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default Role Label</label>
                    <input
                      type="text"
                      value={editingEvent.certificateDefaultRole || ''}
                      onChange={e =>
                        setEditingEvent({ ...editingEvent, certificateDefaultRole: e.target.value })
                      }
                      placeholder="e.g. Official Delegate"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                {/* Guest Speaker / Co-Signatory (2nd Signature) Settings */}
                <div className="pt-3 border-t border-amber-200/80 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="font-semibold text-amber-950 block">
                        Guest Speaker Signature (2nd Signature — Optional)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Adds a Guest Speaker / Co-Signatory beside the Council Director signature on this event&apos;s E-Certificates.
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Guest Speaker Name</label>
                      <input
                        type="text"
                        value={editingEvent.certificateGuestSpeakerName || ''}
                        onChange={e =>
                          setEditingEvent({
                            ...editingEvent,
                            certificateGuestSpeakerName: e.target.value
                          })
                        }
                        placeholder="e.g. Prof. Shazia Waheed"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Guest Speaker Designation / Title
                      </label>
                      <input
                        type="text"
                        value={editingEvent.certificateGuestSpeakerTitle || ''}
                        onChange={e =>
                          setEditingEvent({
                            ...editingEvent,
                            certificateGuestSpeakerTitle: e.target.value
                          })
                        }
                        placeholder="e.g. Keynote Speaker & Mentor"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  <GuestSignatureInput
                    label="Guest Speaker Signature (Upload or Draw)"
                    value={editingEvent.certificateGuestSpeakerSignatureUrl || ''}
                    onChange={url =>
                      setEditingEvent(prev =>
                        prev ? { ...prev, certificateGuestSpeakerSignatureUrl: url } : prev
                      )
                    }
                    suggestedName={
                      editingEvent.certificateGuestSpeakerName || editingEvent.slug || editingEvent.title || 'guest-speaker'
                    }
                  />

                  {editingEvent.id && (
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-slate-500">
                        Already issued certificates for this event?
                      </span>
                      <button
                        type="button"
                        disabled={applyingCoSignatory}
                        onClick={handleApplyGuestSignatoryToExisting}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {applyingCoSignatory
                          ? 'Updating Certificates...'
                          : 'Apply Guest Speaker to Existing Certificates'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <ImageUploader
                  value={editingEvent.image || editingEvent.coverImage || ''}
                  onChange={url => setEditingEvent(prev => (prev ? { ...prev, image: url, coverImage: url } : prev))}
                  label="Event Cover Banner (Optional)"
                  helperText="Upload an event banner or paste an image URL"
                  required={false}
                  suggestedName={editingEvent.slug || [editingEvent.title, editingEvent.category].filter(Boolean).join(' ')}
                  entityType="event"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Image Alt Text (Auto-SEO)</label>
                  <span className="text-[11px] text-emerald-700 font-medium">Auto-generated if left blank</span>
                </div>
                <input
                  type="text"
                  value={editingEvent.imageAlt || ''}
                  onChange={e => setEditingEvent({ ...editingEvent, imageAlt: e.target.value })}
                  placeholder={buildAutoImageAlt({
                    type: 'event',
                    title: editingEvent.title,
                    category: editingEvent.category,
                    location: editingEvent.location
                  })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-semibold text-slate-700">
                    Description (Formatted Agenda, Links &amp; Action Buttons)
                  </label>
                  <span className="text-[11px] text-slate-500">Bold, Lists, Headings, Links &amp; + Add Button</span>
                </div>
                <RichTextEditor
                  value={editingEvent.description || ''}
                  onChange={html => setEditingEvent({ ...editingEvent, description: html })}
                  placeholder="Write event agenda, speakers, highlights, bullet points, or click '+ Add Button' to insert action buttons..."
                  buttonPresets={[
                    { label: 'Register for Event', url: '#registration-section', style: 'primary' },
                    { label: 'Join Virtual Meeting', url: 'https://', style: 'gold' },
                    { label: 'Download Event Schedule', url: 'https://', style: 'outline' },
                    { label: 'Explore Programs', url: '/programs', style: 'outline' }
                  ]}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Tip: Click <strong>+ Add Button</strong> in the editor toolbar to insert styled Navy, Gold, or Outline buttons inside the event description.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-indigo-950 text-white rounded-xl font-bold hover:bg-indigo-900 transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Interactive Event Form Designer Modal */}
      {designingEvent && (
        <EventFormDesignerModal
          event={designingEvent}
          onClose={() => setDesigningEvent(null)}
          onSaved={async () => {
            await refreshData();
          }}
        />
      )}

      {/* Event-Specific Delegate Roster Modal */}
      {registrationsEvent && (
        <EventRegistrationsModal
          event={registrationsEvent}
          onClose={() => setRegistrationsEvent(null)}
          onChanged={async () => {
            await refreshData();
            await fetchAllRegistrations();
            await fetchAllCertificates();
          }}
        />
      )}

      {/* Manual / Custom Event E-Certificate Modal */}
      {isManualCertOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setIsManualCertOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto my-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-amber-600" />
                <h3 className="font-serif font-bold text-lg text-slate-900">Issue Custom Event E-Certificate</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsManualCertOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateManualCertificate} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select Event *</label>
                <select
                  required
                  value={manualCertDraft.eventId}
                  onChange={e => {
                    const nextId = e.target.value;
                    const evt = events.find(ev => ev.id === nextId);
                    setManualCertDraft(d => ({
                      ...d,
                      eventId: nextId,
                      coSignatoryName: evt?.certificateGuestSpeakerName || '',
                      coSignatoryTitle: evt?.certificateGuestSpeakerTitle || '',
                      coSignatorySignatureUrl: evt?.certificateGuestSpeakerSignatureUrl || ''
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {events.map(ev => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.date})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Recipient Full Name *</label>
                  <input
                    type="text"
                    required
                    value={manualCertDraft.recipientName}
                    onChange={e => setManualCertDraft(d => ({ ...d, recipientName: e.target.value }))}
                    placeholder="e.g. Ayesha Siddiqui"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Recipient Email (Optional)</label>
                  <input
                    type="email"
                    value={manualCertDraft.recipientEmail}
                    onChange={e => setManualCertDraft(d => ({ ...d, recipientEmail: e.target.value }))}
                    placeholder="participant@example.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Certificate Type</label>
                  <select
                    value={manualCertDraft.certificateType}
                    onChange={e =>
                      setManualCertDraft(d => ({
                        ...d,
                        certificateType: e.target.value as EventCertificateCategory
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="Participation">Certificate of Participation</option>
                    <option value="Leadership">Certificate of Leadership</option>
                    <option value="Achievement">Certificate of Achievement</option>
                    <option value="Appreciation">Certificate of Appreciation</option>
                    <option value="Speaker">Certificate of Speaking</option>
                    <option value="Organizer">Certificate of Organization</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Role / Distinction *</label>
                  <input
                    type="text"
                    required
                    value={manualCertDraft.roleLabel}
                    onChange={e => setManualCertDraft(d => ({ ...d, roleLabel: e.target.value }))}
                    placeholder="Official Delegate / Guest Speaker"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Organization / University</label>
                  <input
                    type="text"
                    value={manualCertDraft.organization}
                    onChange={e => setManualCertDraft(d => ({ ...d, organization: e.target.value }))}
                    placeholder="Optional"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City / Chapter</label>
                  <input
                    type="text"
                    value={manualCertDraft.city}
                    onChange={e => setManualCertDraft(d => ({ ...d, city: e.target.value }))}
                    placeholder="e.g. Sialkot"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Custom Citation Text (Optional — auto-generated if left blank)
                </label>
                <textarea
                  rows={2}
                  value={manualCertDraft.citationText}
                  onChange={e => setManualCertDraft(d => ({ ...d, citationText: e.target.value }))}
                  placeholder="Leave blank to use NexGen Council's formal citation template..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                <span className="font-semibold text-amber-950 block">
                  Guest Speaker / Co-Signatory (2nd Signature — Optional)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Guest Speaker Name</label>
                    <input
                      type="text"
                      value={manualCertDraft.coSignatoryName}
                      onChange={e =>
                        setManualCertDraft(d => ({ ...d, coSignatoryName: e.target.value }))
                      }
                      placeholder="e.g. Prof. Shazia Waheed"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Guest Speaker Title</label>
                    <input
                      type="text"
                      value={manualCertDraft.coSignatoryTitle}
                      onChange={e =>
                        setManualCertDraft(d => ({ ...d, coSignatoryTitle: e.target.value }))
                      }
                      placeholder="e.g. Keynote Speaker"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
                <GuestSignatureInput
                  label="Guest Speaker Signature"
                  value={manualCertDraft.coSignatorySignatureUrl}
                  onChange={url =>
                    setManualCertDraft(d => ({ ...d, coSignatorySignatureUrl: url }))
                  }
                  suggestedName={manualCertDraft.coSignatoryName || 'guest-speaker'}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsManualCertOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manualCertSaving}
                  className="px-5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {manualCertSaving ? 'Issuing...' : 'Issue E-Certificate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Event E-Certificate Preview & Export Modal */}
      {activeCertificate && (
        <EventCertificateModal
          certificate={activeCertificate}
          isAdmin={true}
          onClose={() => setActiveCertificate(null)}
          onUpdated={updated => {
            setAllCertificates(prev => prev.map(c => (c.id === updated.id ? updated : c)));
            setActiveCertificate(updated);
          }}
        />
      )}
    </div>
  );
};
