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
  X
} from 'lucide-react';
import { EventItem, EventRegistration, EventRegistrationStatus } from '../../types.ts';
import { ImageUploader } from '../common/ImageUploader.tsx';
import { buildAutoImageAlt } from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';
import { resolveEventRegistrationForm } from '../../lib/eventFormDefaults.ts';
import { EventFormDesignerModal } from './EventFormDesignerModal.tsx';
import { EventRegistrationsModal } from './EventRegistrationsModal.tsx';

const REG_STATUS_BADGE: Record<EventRegistrationStatus, string> = {
  Confirmed: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  'Checked In': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Waitlisted: 'bg-amber-50 text-amber-800 border-amber-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200'
};

export const AdminEvents: React.FC = () => {
  const { events, refreshData, addToast } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'events' | 'registrations'>('events');
  const [editingEvent, setEditingEvent] = useState<Partial<EventItem> | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [designingEvent, setDesigningEvent] = useState<EventItem | null>(null);
  const [registrationsEvent, setRegistrationsEvent] = useState<EventItem | null>(null);

  // Cross-event registrations ledger state
  const [allRegistrations, setAllRegistrations] = useState<EventRegistration[]>([]);
  const [loadingRegs, setLoadingRegs] = useState(false);
  const [regSearch, setRegSearch] = useState('');
  const [regEventFilter, setRegEventFilter] = useState('All');
  const [regStatusFilter, setRegStatusFilter] = useState('All');
  const [inspectingReg, setInspectingReg] = useState<EventRegistration | null>(null);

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

  useEffect(() => {
    fetchAllRegistrations();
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
      waitlistEnabled: Boolean(evt.waitlistEnabled)
    });
    setIsModalOpen(true);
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
        waitlistEnabled: Boolean(editingEvent.waitlistEnabled)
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900">
            Events, Registration Forms &amp; Delegates
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Design custom delegate registration forms per event, manage seat capacities, and inspect attendee rosters.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 border border-slate-200">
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
                      {evt.description}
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
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDesigningEvent(evt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border border-indigo-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Design Form</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegistrationsEvent(evt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap tabular-nums"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>Roster ({submissionCount})</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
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
      ) : (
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
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 space-y-5 shadow-2xl relative my-8 max-h-[92vh] overflow-y-auto">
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
                  <input
                    type="date"
                    value={editingEvent.date || ''}
                    onChange={e => setEditingEvent({ ...editingEvent, date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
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
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingEvent.description || ''}
                  onChange={e => setEditingEvent({ ...editingEvent, description: e.target.value })}
                  placeholder="Event agenda and target audience..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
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
          }}
        />
      )}
    </div>
  );
};
