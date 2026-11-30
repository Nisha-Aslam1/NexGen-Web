import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Search,
  CheckCircle2,
  Copy,
  Check,
  FileText,
  X
} from 'lucide-react';
import { EventItem, EventFormField } from '../../types.ts';
import { resolveEventRegistrationForm } from '../../lib/eventFormDefaults.ts';
import { NotFoundPage } from './NotFoundPage.tsx';
import {
  buildAutoImageAlt,
  buildAutoImageCaption,
  buildImageObjectSchema,
  resolvePublicImageUrl
} from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';

export const EventsPage: React.FC = () => {
  const { events, setActivePage, addToast, selectedEventSlug, isLoadingPublicData, refreshData } = useApp();
  const [tab, setTab] = useState<'Upcoming' | 'Past'>('Upcoming');
  const [search, setSearch] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [formAnswers, setFormAnswers] = useState<Record<string, string | string[] | boolean>>({});
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submittingRsvp, setSubmittingRsvp] = useState(false);
  const [rsvpResult, setRsvpResult] = useState<{
    status: 'ok' | 'waitlisted';
    code?: string;
    message?: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const registrationSectionRef = useRef<HTMLDivElement>(null);
  const shouldJumpToRegistrationRef = useRef<boolean>(false);
  const jumpedAtRef = useRef<number>(0);

  const matchedEvent = selectedEventSlug
    ? events.find(
        e =>
          (e.slug && e.slug.toLowerCase() === selectedEventSlug.toLowerCase()) ||
          e.id.toLowerCase() === selectedEventSlug.toLowerCase()
      ) || null
    : null;

  const effectiveEvent = selectedEvent || matchedEvent;

  // Sync selectedEventSlug from URL and refresh selectedEvent when events list updates
  useEffect(() => {
    if (selectedEventSlug) {
      if (matchedEvent) {
        try {
          const pendingJumpId = sessionStorage.getItem('nexgen_focus_event_registration');
          if (pendingJumpId && (pendingJumpId === matchedEvent.id || pendingJumpId === matchedEvent.slug)) {
            sessionStorage.removeItem('nexgen_focus_event_registration');
            shouldJumpToRegistrationRef.current = true;
          }
        } catch {
          // ignore storage errors
        }
        const isDifferentEvent = !selectedEvent || selectedEvent.id !== matchedEvent.id;
        setSelectedEvent(matchedEvent);
        if (isDifferentEvent) {
          initFormStateForEvent(matchedEvent);
        }
      }
    } else if (selectedEvent) {
      const latest = events.find(e => e.id === selectedEvent.id);
      if (latest && latest !== selectedEvent) {
        setSelectedEvent(latest);
      }
    }
  }, [selectedEventSlug, matchedEvent, events]);

  // Auto-scroll modal directly to the registration form when opened via card CTA button
  useEffect(() => {
    if (!selectedEvent || !shouldJumpToRegistrationRef.current) return;
    shouldJumpToRegistrationRef.current = false;
    jumpedAtRef.current = Date.now();

    const timer = window.setTimeout(() => {
      const section = registrationSectionRef.current;
      if (!section) return;
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const firstInput = section.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])'
      );
      if (firstInput) {
        window.setTimeout(() => {
          firstInput.focus({ preventScroll: true });
        }, 220);
      }
    }, 90);

    return () => window.clearTimeout(timer);
  }, [selectedEvent?.id]);

  const isNotFoundSlug = Boolean(selectedEventSlug && !isLoadingPublicData && !matchedEvent);
  const shouldSkipSeo = Boolean(selectedEventSlug && (isLoadingPublicData || !matchedEvent));

  const effectiveEventRawImg = effectiveEvent?.coverImage || effectiveEvent?.image || '/banner.png';
  const effectiveEventImage =
    resolvePublicImageUrl(effectiveEventRawImg, window.location.origin, {
      allowDataUrl: true,
      fallbackPath: '/banner.png'
    }) || '/banner.png';
  const effectiveEventAlt = effectiveEvent
    ? buildAutoImageAlt({
        type: 'event',
        customAlt: effectiveEvent.imageAlt,
        title: effectiveEvent.title,
        category: effectiveEvent.category,
        location: effectiveEvent.location
      })
    : 'Upcoming Events, Summits & Workshops — NexGen Council';

  useDocumentSEO({
    skip: shouldSkipSeo,
    title: effectiveEvent
      ? `${effectiveEvent.title} | Events Calendar | NexGen Council`
      : 'Upcoming Events, Summits & Workshops | NexGen Council',
    description: effectiveEvent
      ? `${effectiveEvent.description} Organized by NexGen Council in ${effectiveEvent.location}.`
      : 'Join NexGen Council for upcoming youth leadership summits, policy debates, and women empowerment community symposiums.',
    canonicalPath: effectiveEvent ? `/events/${effectiveEvent.slug || effectiveEvent.id}` : '/events',
    ogType: 'website',
    ogImage: effectiveEventImage,
    ogImageAlt: effectiveEventAlt,
    jsonLd: effectiveEvent
      ? {
          '@context': 'https://schema.org',
          '@type': 'Event',
          name: effectiveEvent.title,
          description: effectiveEvent.description,
          startDate: effectiveEvent.date,
          eventStatus: 'https://schema.org/EventScheduled',
          eventAttendanceMode: effectiveEvent.isVirtual
            ? 'https://schema.org/OnlineEventAttendanceMode'
            : 'https://schema.org/OfflineEventAttendanceMode',
          maximumAttendeeCapacity: effectiveEvent.capacity || undefined,
          image: [
            buildImageObjectSchema({
              url: effectiveEventImage,
              alt: effectiveEventAlt,
              name: effectiveEvent.title,
              caption: buildAutoImageCaption({
                type: 'event',
                customAlt: effectiveEvent.imageAlt,
                title: effectiveEvent.title,
                category: effectiveEvent.category,
                location: effectiveEvent.location,
                summary: effectiveEvent.description
              }),
              pageUrl: `${window.location.origin}/events/${effectiveEvent.slug || effectiveEvent.id}`,
              representativeOfPage: true
            })
          ],
          location: {
            '@type': 'Place',
            name: effectiveEvent.location,
            address: {
              '@type': 'PostalAddress',
              addressLocality: effectiveEvent.location
            }
          },
          organizer: {
            '@type': 'NGO',
            name: 'NexGen Council',
            url: window.location.origin
          }
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'NexGen Council Events & Summits',
          itemListElement: events.map((e, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: e.title,
            image: resolvePublicImageUrl(e.coverImage || e.image, window.location.origin, { allowDataUrl: false }) || undefined,
            url: `${window.location.origin}/events/${e.slug || e.id}`
          }))
        }
  });

  if (isNotFoundSlug) {
    return <NotFoundPage />;
  }

  const filteredEvents = events.filter(e => {
    const matchesTab = tab === 'Upcoming' ? e.status === 'Upcoming' : e.status === 'Past';
    const matchesSearch =
      e.title.toLowerCase().includes(search.toLowerCase()) ||
      e.location.toLowerCase().includes(search.toLowerCase()) ||
      e.category.toLowerCase().includes(search.toLowerCase());
    return matchesTab && matchesSearch;
  });

  const initFormStateForEvent = (evt: EventItem) => {
    const cfg = resolveEventRegistrationForm(evt);
    const initial: Record<string, string | string[] | boolean> = {};
    cfg.fields.forEach(f => {
      if (f.type === 'checkbox') initial[f.id] = false;
      else if (f.type === 'multi_checkbox') initial[f.id] = [];
      else initial[f.id] = '';
    });
    setFormAnswers(initial);
    setTermsAccepted(false);
    setRsvpResult(null);
    setCopiedCode(false);
  };

  const openEventModal = (evt: EventItem, focusRegistration = false) => {
    shouldJumpToRegistrationRef.current = focusRegistration;
    setSelectedEvent(evt);
    setActivePage('events', evt.slug || evt.id);
    initFormStateForEvent(evt);
  };

  const closeEventModal = () => {
    shouldJumpToRegistrationRef.current = false;
    jumpedAtRef.current = 0;
    setSelectedEvent(null);
    setActivePage('events', null);
    setRsvpResult(null);
  };

  const updateAnswer = (fieldId: string, val: string | string[] | boolean) => {
    setFormAnswers(prev => ({ ...prev, [fieldId]: val }));
  };

  const toggleMultiCheckbox = (fieldId: string, option: string) => {
    setFormAnswers(prev => {
      const current = Array.isArray(prev[fieldId]) ? (prev[fieldId] as string[]) : [];
      const exists = current.includes(option);
      return {
        ...prev,
        [fieldId]: exists ? current.filter(item => item !== option) : [...current, option]
      };
    });
  };

  const handleRsvpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    const cfg = resolveEventRegistrationForm(selectedEvent);

    for (const field of cfg.fields) {
      const val = formAnswers[field.id];
      if (field.type === 'checkbox') {
        if (field.required && val !== true) {
          addToast(`Please check "${field.label}" to continue.`, 'error');
          return;
        }
      } else if (field.type === 'multi_checkbox') {
        if (field.required && (!Array.isArray(val) || val.length === 0)) {
          addToast(`Please select at least one option for "${field.label}".`, 'error');
          return;
        }
      } else {
        const str = typeof val === 'string' ? val.trim() : '';
        if (field.required && !str) {
          addToast(`Please fill in "${field.label}".`, 'error');
          return;
        }
      }
    }

    if (cfg.requireTermsAgreement && !termsAccepted) {
      addToast('Please accept the event participation terms before submitting.', 'error');
      return;
    }

    setSubmittingRsvp(true);
    try {
      const res = await fetch(`/api/events/${selectedEvent.id}/rsvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: formAnswers,
          termsAccepted
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not record registration.');
      }
      if (data.event) {
        setSelectedEvent(data.event);
      }
      setRsvpResult({
        status: data.status === 'waitlisted' ? 'waitlisted' : 'ok',
        code: data.registrationCode || data.registration?.registrationCode,
        message: data.message
      });
      addToast(data.message || 'Your delegate registration has been recorded!', 'success');
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Unable to register right now.', 'error');
    } finally {
      setSubmittingRsvp(false);
    }
  };

  const copyRegistrationCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      addToast('Copy not supported in this browser — please note your code manually.', 'info');
    }
  };

  const renderDynamicField = (field: EventFormField) => {
    const val = formAnswers[field.id];
    const colClass = field.width === 'half' ? 'sm:col-span-1 col-span-2' : 'col-span-2';
    const baseInputClass =
      'w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-500';

    if (field.type === 'checkbox') {
      return (
        <div key={field.id} className={colClass}>
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-50">
            <input
              type="checkbox"
              checked={Boolean(val)}
              onChange={e => updateAnswer(field.id, e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded text-indigo-950"
            />
            <span className="text-xs text-slate-700 leading-snug">
              <strong className="font-semibold text-slate-900">
                {field.label}
                {field.required && <span className="text-rose-600 ml-0.5">*</span>}
              </strong>
              {field.helpText && <span className="block text-[11px] text-slate-500 mt-0.5">{field.helpText}</span>}
            </span>
          </label>
        </div>
      );
    }

    if (field.type === 'multi_checkbox') {
      const selectedArr = Array.isArray(val) ? val : [];
      return (
        <div key={field.id} className={`${colClass} space-y-1.5`}>
          <label className="block text-xs font-semibold text-slate-800">
            {field.label}
            {field.required && <span className="text-rose-600 ml-0.5">*</span>}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(field.options || []).map(opt => {
              const checked = selectedArr.includes(opt);
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 font-medium'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMultiCheckbox(field.id, opt)}
                    className="w-3.5 h-3.5 rounded text-indigo-950"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
          {field.helpText && <p className="text-[11px] text-slate-500">{field.helpText}</p>}
        </div>
      );
    }

    if (field.type === 'radio') {
      return (
        <div key={field.id} className={`${colClass} space-y-1.5`}>
          <label className="block text-xs font-semibold text-slate-800">
            {field.label}
            {field.required && <span className="text-rose-600 ml-0.5">*</span>}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(field.options || []).map(opt => {
              const active = val === opt;
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                    active
                      ? 'border-indigo-600 bg-indigo-50/80 text-indigo-950 font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name={`evt_field_${field.id}`}
                    value={opt}
                    checked={active}
                    onChange={() => updateAnswer(field.id, opt)}
                    className="w-3.5 h-3.5 text-indigo-950"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
          {field.helpText && <p className="text-[11px] text-slate-500">{field.helpText}</p>}
        </div>
      );
    }

    return (
      <div key={field.id} className={`${colClass} space-y-1`}>
        <label className="block text-xs font-semibold text-slate-800">
          {field.label}
          {field.required && <span className="text-rose-600 ml-0.5">*</span>}
        </label>
        {field.type === 'textarea' ? (
          <textarea
            rows={3}
            required={field.required}
            value={typeof val === 'string' ? val : ''}
            onChange={e => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || ''}
            className={`${baseInputClass} resize-y`}
          />
        ) : field.type === 'select' ? (
          <select
            required={field.required}
            value={typeof val === 'string' ? val : ''}
            onChange={e => updateAnswer(field.id, e.target.value)}
            className={baseInputClass}
          >
            <option value="">Select an option...</option>
            {(field.options || []).map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={field.type === 'phone' ? 'tel' : field.type}
            required={field.required}
            value={typeof val === 'string' ? val : ''}
            onChange={e => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || ''}
            className={`${baseInputClass} ${field.type === 'number' || field.type === 'phone' || field.type === 'date' ? 'tabular-nums' : ''}`}
          />
        )}
        {field.helpText && <p className="text-[11px] text-slate-500">{field.helpText}</p>}
      </div>
    );
  };

  const renderCapacityBlock = (evt: EventItem) => {
    if (evt.showCapacity === false) return null;
    const cap = Number(evt.capacity || 0);
    const reg = Number(evt.registeredCount || 0);
    if (cap <= 0) {
      return (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Capacity: Open Seating</span>
        </div>
      );
    }
    const isFull = reg >= cap;

    return (
      <div className="flex items-center gap-2 text-xs text-slate-600">
        <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span className="tabular-nums">
          Capacity: <strong className="font-semibold text-slate-800">{cap} seats</strong>
          {isFull ? (evt.waitlistEnabled ? ' · Full (Waitlist Open)' : ' · Full') : ''}
        </span>
      </div>
    );
  };

  const selectedCap = Number(selectedEvent?.capacity || 0);
  const selectedReg = Number(selectedEvent?.registeredCount || 0);
  const selectedIsFull = selectedCap > 0 && selectedReg >= selectedCap;

  return (
    <div className="space-y-12 pb-20">
      {/* Header */}
      <section className="bg-slate-900 text-white py-16 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">
            Council Calendar · Leadership Gatherings
          </p>
          <h1 className="text-3xl sm:text-5xl font-serif font-bold tracking-tight text-balance">
            Conferences, Summits &amp; Community Gatherings
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed">
            Participate in our interactive conferences, youth leadership plenaries, and regional grassroots outreach sessions.
          </p>
        </div>
      </section>

      {/* Tabs & Search */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('Upcoming')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'Upcoming' ? 'bg-white text-indigo-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upcoming Events ({events.filter(e => e.status === 'Upcoming').length})
            </button>
            <button
              type="button"
              onClick={() => setTab('Past')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'Past' ? 'bg-white text-indigo-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Past Archive ({events.filter(e => e.status === 'Past').length})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by title, category, venue..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
          </div>
        </div>
      </section>

      {/* Events List */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {filteredEvents.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-slate-200 p-8">
            <Calendar className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-lg font-serif font-bold text-slate-800">No events found</h3>
            <p className="text-xs text-slate-500 mt-1">Check back soon for new announcements.</p>
          </div>
        ) : (
          <MasonryGrid
            items={filteredEvents}
            getKey={evt => evt.id}
            gapClass="gap-6"
            estimateWeight={evt => ((evt.coverImage || evt.image || '').trim() ? 2.1 : 1)}
            renderItem={evt => {
              const cap = Number(evt.capacity || 0);
              const reg = Number(evt.registeredCount || 0);
              const isFull = cap > 0 && reg >= cap;
              const rawImg = (evt.coverImage || evt.image || '').trim();
              const evtCover = rawImg ? (rawImg.startsWith('uploads/') ? `/${rawImg}` : rawImg) : null;

              return (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-lg transition-all flex flex-col">
                  {evtCover && (
                    <div
                      onClick={() => openEventModal(evt)}
                      className="w-full overflow-hidden bg-slate-100 relative flex items-center justify-center cursor-pointer group"
                    >
                      <img
                        src={evtCover}
                        alt={buildAutoImageAlt({
                          type: 'event',
                          customAlt: evt.imageAlt,
                          title: evt.title,
                          category: evt.category,
                          location: evt.location
                        })}
                        title={`${evt.title} — NexGen Council`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const container = e.currentTarget.parentElement;
                          if (container) container.style.display = 'none';
                        }}
                        className="w-full h-auto block object-contain group-hover:scale-[1.02] transition-transform duration-500"
                      />
                    </div>
                  )}

                  <div className="p-6 flex flex-col space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold text-indigo-950">
                          {evt.category}
                        </span>
                        <span className="flex items-center gap-1.5 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-amber-600" />
                          {new Date(evt.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                        </span>
                      </div>

                      <h3 className="font-serif font-bold text-lg text-slate-900 leading-snug">
                        {evt.title}
                      </h3>

                      <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed whitespace-pre-line">
                        {evt.description}
                      </p>

                      <div className="space-y-2 text-xs text-slate-500 pt-3 border-t border-slate-100">
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{evt.time}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{evt.location}</span>
                        </div>
                        {renderCapacityBlock(evt)}
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => openEventModal(evt)}
                        className="text-xs font-semibold text-indigo-950 hover:underline cursor-pointer"
                      >
                        Details &amp; Agenda →
                      </button>

                      {tab === 'Upcoming' && (
                        <button
                          type="button"
                          onClick={() => openEventModal(evt, true)}
                          className="px-3.5 py-2 bg-indigo-950 text-white rounded-xl text-xs font-semibold hover:bg-indigo-900 transition-colors cursor-pointer shadow-xs"
                        >
                          {isFull ? (evt.waitlistEnabled ? 'Join Waitlist' : 'View Status') : 'RSVP / Register'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }}
          />
        )}
      </section>

      {/* Event Details & RSVP Modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-hidden"
          onClick={closeEventModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="events-page-modal-title"
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative animate-in fade-in zoom-in-95"
            onClick={e => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-4 shrink-0 bg-white">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider">
                  {selectedEvent.category} · {selectedEvent.status}
                </p>
                <h3 id="events-page-modal-title" className="text-xl sm:text-2xl font-serif font-bold text-slate-900 leading-snug">
                  {selectedEvent.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeEventModal}
                className="text-slate-500 hover:text-slate-900 hover:bg-slate-100 p-2 rounded-full cursor-pointer shrink-0 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-5 space-y-5 overscroll-contain">
              {(() => {
                const rawModalImg = (selectedEvent.coverImage || selectedEvent.image || '').trim();
                const modalImg = rawModalImg ? (rawModalImg.startsWith('uploads/') ? `/${rawModalImg}` : rawModalImg) : null;
                if (!modalImg) return null;
                return (
                  <div className="rounded-2xl overflow-hidden bg-slate-100 flex items-center justify-center">
                    <img
                      src={modalImg}
                      alt={buildAutoImageAlt({
                        type: 'event',
                        customAlt: selectedEvent.imageAlt,
                        title: selectedEvent.title,
                        category: selectedEvent.category,
                        location: selectedEvent.location
                      })}
                      title={`${selectedEvent.title} — NexGen Council`}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onLoad={() => {
                        if (jumpedAtRef.current && Date.now() - jumpedAtRef.current < 1500) {
                          registrationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                      }}
                      onError={(e) => {
                        const container = e.currentTarget.parentElement;
                        if (container) container.style.display = 'none';
                      }}
                      className="w-full h-auto block object-contain"
                    />
                  </div>
                );
              })()}

              <div className="space-y-2.5 text-xs text-slate-600 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-900 shrink-0" />
                  <span>Date: <strong>{selectedEvent.date}</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-indigo-900 shrink-0" />
                  <span>Time: <strong>{selectedEvent.time}</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-indigo-900 shrink-0" />
                  <span>Location: <strong>{selectedEvent.location}</strong></span>
                </div>
                {selectedEvent.showCapacity !== false && (
                  <div className="pt-1 border-t border-slate-200">
                    {renderCapacityBlock(selectedEvent)}
                  </div>
                )}
              </div>

              <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line break-words">
                {selectedEvent.description}
              </p>

              {/* Dynamic Admin-Designed Registration Form or Confirmation */}
              {selectedEvent.status === 'Upcoming' && (() => {
                const activeForm = resolveEventRegistrationForm(selectedEvent);
                if (activeForm.enabled === false) {
                  return (
                    <div ref={registrationSectionRef} className="border-t border-slate-200 pt-4 scroll-mt-4">
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs text-center space-y-1">
                        <p className="font-semibold text-sm text-slate-900">Registration Closed Online</p>
                        <p>Online registration for this gathering is currently paused by the event organizer.</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <div ref={registrationSectionRef} className="border-t border-slate-200 pt-4 scroll-mt-4">
                    {rsvpResult ? (
                      <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-3 text-center">
                        <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                        <div className="space-y-1">
                          <p className="font-bold text-sm">
                            {rsvpResult.status === 'waitlisted' ? 'Added to Priority Waitlist' : 'Delegate Registration Confirmed'}
                          </p>
                          <p className="text-emerald-900/90 leading-relaxed max-w-md mx-auto">
                            {rsvpResult.message}
                          </p>
                        </div>
                        {rsvpResult.code && (
                          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-emerald-200 text-slate-900 shadow-xs">
                            <span className="text-[11px] text-slate-500">Pass Code:</span>
                            <code className="font-mono font-bold text-xs tracking-wide">{rsvpResult.code}</code>
                            <button
                              type="button"
                              onClick={() => copyRegistrationCode(rsvpResult.code!)}
                              className="p-1 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
                              title="Copy pass code"
                            >
                              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : selectedIsFull && !selectedEvent.waitlistEnabled ? (
                      <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs text-center space-y-1">
                        <p className="font-semibold text-sm">Delegate Capacity Reached</p>
                        <p>All {selectedCap} seats for this session are currently filled.</p>
                      </div>
                    ) : (
                      <form onSubmit={handleRsvpSubmit} className="space-y-4">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-indigo-800 shrink-0" />
                            <h4 className="text-sm font-serif font-bold text-slate-900">
                              {selectedIsFull && selectedEvent.waitlistEnabled
                                ? 'Session Full — Join Priority Waitlist'
                                : activeForm.formTitle || 'Delegate Registration Form'}
                            </h4>
                          </div>
                          {activeForm.formSubtitle && (
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              {activeForm.formSubtitle}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          {activeForm.fields.map(field => renderDynamicField(field))}
                        </div>

                        {activeForm.requireTermsAgreement && (
                          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={termsAccepted}
                              onChange={e => setTermsAccepted(e.target.checked)}
                              className="mt-0.5 w-4 h-4 rounded text-indigo-950"
                            />
                            <span className="text-[11px] text-slate-700 leading-snug">
                              {activeForm.termsText ||
                                'I confirm the details provided are accurate and agree to abide by the NexGen Council event guidelines.'}
                              <span className="text-rose-600 ml-0.5">*</span>
                            </span>
                          </label>
                        )}

                        <button
                          type="submit"
                          disabled={submittingRsvp}
                          className="w-full py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          {submittingRsvp
                            ? 'Recording Registration...'
                            : selectedIsFull && selectedEvent.waitlistEnabled
                            ? 'Join Event Waitlist'
                            : activeForm.submitButtonLabel || 'Confirm Delegate Registration'}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Sticky Footer */}
            <div className="px-6 sm:px-8 py-4 border-t border-slate-100 flex items-center justify-end shrink-0 bg-slate-50/70">
              <button
                type="button"
                onClick={closeEventModal}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
