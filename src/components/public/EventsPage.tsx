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
  Award,
  ExternalLink,
  Video
} from 'lucide-react';
import { EventItem, EventFormField, EventCertificate } from '../../types.ts';
import { resolveEventRegistrationForm } from '../../lib/eventFormDefaults.ts';
import { NotFoundPage } from './NotFoundPage.tsx';
import { EventCertificateModal } from '../shared/EventCertificateModal.tsx';
import {
  buildAutoImageAlt,
  buildAutoImageCaption,
  buildImageObjectSchema,
  resolvePublicImageUrl
} from '../../lib/imageSeo.ts';
import { MasonryGrid } from '../common/MasonryGrid.tsx';
import { FormattedText } from '../shared/FormattedText.tsx';
import { stripRichTextToPlain } from '../../lib/richText.ts';
import { TurnstileWidget } from '../shared/TurnstileWidget.tsx';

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
    certificate?: EventCertificate;
    linkedMeeting?: {
      meetingCode: string;
      title: string;
      scheduledStart?: string;
      status?: string;
      minAttendanceMinutes?: number;
    };
  } | null>(null);
  const [activeCertificate, setActiveCertificate] = useState<EventCertificate | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileStrictRequired, setTurnstileStrictRequired] = useState(false);
  const registrationSectionRef = useRef<HTMLDivElement>(null);
  const shouldJumpToRegistrationRef = useRef<boolean>(false);
  const jumpedAtRef = useRef<number>(0);

  const matchedEvent = selectedEventSlug
    ? events.find(
        e =>
          e.status !== 'Draft' &&
          ((e.slug && e.slug.toLowerCase() === selectedEventSlug.toLowerCase()) ||
            e.id.toLowerCase() === selectedEventSlug.toLowerCase())
      ) || null
    : null;

  const effectiveEvent = selectedEvent || matchedEvent;

  // Sync selectedEventSlug from URL and refresh selectedEvent when events list updates
  useEffect(() => {
    if (selectedEventSlug) {
      if (matchedEvent) {
        try {
          const pendingJumpId = sessionStorage.getItem('nexgen_focus_event_registration');
          const isDirectFormUrl =
            typeof window !== 'undefined' &&
            (window.location.pathname.endsWith('/form') ||
              window.location.pathname.endsWith('/register') ||
              window.location.search.includes('form') ||
              window.location.search.includes('register') ||
              window.location.hash.includes('form') ||
              window.location.hash.includes('register'));

          if (
            (pendingJumpId && (pendingJumpId === matchedEvent.id || pendingJumpId === matchedEvent.slug)) ||
            isDirectFormUrl
          ) {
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

  const rawEffectiveImg = (effectiveEvent?.coverImage || effectiveEvent?.image || '').trim();
  const normalizedEffectiveImg = rawEffectiveImg
    ? rawEffectiveImg.startsWith('uploads/')
      ? `/${rawEffectiveImg}`
      : rawEffectiveImg
    : '';
  const effectiveEventImage =
    effectiveEvent && normalizedEffectiveImg
      ? resolvePublicImageUrl(normalizedEffectiveImg, window.location.origin, {
          allowDataUrl: true
        }) || ''
      : '';
  const hasEffectiveEventImage = Boolean(effectiveEvent && effectiveEventImage);
  const effectiveEventAlt =
    effectiveEvent && hasEffectiveEventImage
      ? buildAutoImageAlt({
          type: 'event',
          customAlt: effectiveEvent.imageAlt,
          title: effectiveEvent.title,
          category: effectiveEvent.category,
          location: effectiveEvent.location
        })
      : 'Upcoming Events, Summits & Workshops — NexGen Council';

  const effectiveEventPlainDesc = effectiveEvent ? stripRichTextToPlain(effectiveEvent.description) : '';

  const isDirectEventFormRoute =
    typeof window !== 'undefined' && /\/(form|register)$/i.test(window.location.pathname.replace(/\/+$/, ''));

  useDocumentSEO({
    skip: shouldSkipSeo,
    title: effectiveEvent
      ? isDirectEventFormRoute
        ? `Register: ${effectiveEvent.title} | NexGen Council`
        : `${effectiveEvent.title} | Events Calendar | NexGen Council`
      : 'Upcoming Events, Summits & Workshops | NexGen Council',
    description: effectiveEvent
      ? `${effectiveEventPlainDesc || effectiveEvent.title} Organized by NexGen Council in ${effectiveEvent.location}.`
      : 'Join NexGen Council for upcoming youth leadership summits, policy debates, and women empowerment community symposiums.',
    canonicalPath: effectiveEvent
      ? `/events/${effectiveEvent.slug || effectiveEvent.id}${isDirectEventFormRoute ? '/form' : ''}`
      : '/events',
    ogType: 'website',
    ogImage: effectiveEvent ? effectiveEventImage : '/logo.png',
    ogImageAlt: effectiveEvent ? (hasEffectiveEventImage ? effectiveEventAlt : '') : effectiveEventAlt,
    jsonLd: effectiveEvent
      ? (() => {
          const evtSlug = effectiveEvent.slug || effectiveEvent.id;
          const evtUrl = `${window.location.origin}/events/${evtSlug}`;
          const evtCap = Number(effectiveEvent.capacity || 0);
          const evtReg = Number(effectiveEvent.registeredCount || 0);
          const evtIsFull = evtCap > 0 && evtReg >= evtCap;
          const offerAvailability =
            effectiveEvent.status === 'Past' || (evtIsFull && !effectiveEvent.waitlistEnabled)
              ? 'https://schema.org/SoldOut'
              : 'https://schema.org/InStock';
          const isIsoEventDate = /^\d{4}-\d{2}-\d{2}/.test((effectiveEvent.date || '').trim());
          const fallbackIsoDate = (effectiveEvent.createdAt || new Date().toISOString()).split('T')[0];
          const schemaEventDate = isIsoEventDate ? effectiveEvent.date : fallbackIsoDate;
          const offerValidFrom =
            (effectiveEvent.createdAt || (isIsoEventDate ? effectiveEvent.date : '') || '').split('T')[0] ||
            undefined;

          return {
            '@context': 'https://schema.org',
            '@type': 'Event',
            name: effectiveEvent.title,
            description: effectiveEventPlainDesc || effectiveEvent.title,
            startDate: schemaEventDate,
            endDate: schemaEventDate,
            eventStatus: 'https://schema.org/EventScheduled',
            eventAttendanceMode: effectiveEvent.isVirtual
              ? 'https://schema.org/OnlineEventAttendanceMode'
              : 'https://schema.org/OfflineEventAttendanceMode',
            maximumAttendeeCapacity: effectiveEvent.capacity || undefined,
            ...(hasEffectiveEventImage
              ? {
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
                        summary: effectiveEventPlainDesc
                      }),
                      pageUrl: evtUrl,
                      representativeOfPage: true
                    })
                  ]
                }
              : {}),
            location: effectiveEvent.isVirtual
              ? {
                  '@type': 'VirtualLocation',
                  name: effectiveEvent.location || 'Online',
                  url: evtUrl
                }
              : {
                  '@type': 'Place',
                  name: effectiveEvent.location,
                  address: {
                    '@type': 'PostalAddress',
                    addressLocality: effectiveEvent.location
                  }
                },
            performer: {
              '@type': 'PerformingGroup',
              name: 'NexGen Council'
            },
            offers: {
              '@type': 'Offer',
              url: evtUrl,
              price: '0',
              priceCurrency: 'PKR',
              availability: offerAvailability,
              ...(offerValidFrom ? { validFrom: offerValidFrom } : {})
            },
            organizer: {
              '@type': 'NGO',
              name: 'NexGen Council',
              url: window.location.origin
            }
          };
        })()
      : {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'NexGen Council Events & Summits',
          itemListElement: events
            .filter(e => e.status !== 'Draft')
            .map((e, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: e.title,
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
    setActiveCertificate(null);
    setCopiedCode(false);
  };

  const openEventModal = (evt: EventItem, focusRegistration = false) => {
    shouldJumpToRegistrationRef.current = focusRegistration;
    setSelectedEvent(evt);
    setActivePage('events', evt.slug || evt.id);
    initFormStateForEvent(evt);
    if (!focusRegistration) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const closeEventModal = () => {
    shouldJumpToRegistrationRef.current = false;
    jumpedAtRef.current = 0;
    setSelectedEvent(null);
    setActivePage('events', null);
    setRsvpResult(null);
    setActiveCertificate(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

    if (turnstileStrictRequired && !turnstileToken) {
      addToast('Please complete the Cloudflare Turnstile security check before submitting.', 'error');
      return;
    }

    setSubmittingRsvp(true);
    try {
      const res = await fetch(`/api/events/${selectedEvent.id}/rsvp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: formAnswers,
          termsAccepted,
          cfTurnstileToken: turnstileToken || undefined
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
        message: data.message,
        certificate: data.certificate || undefined,
        linkedMeeting: data.linkedMeeting || undefined
      });
      addToast(
        stripRichTextToPlain(data.message) || 'Your delegate registration has been recorded!',
        'success'
      );
      await refreshData();
    } catch (err: any) {
      addToast(err.message || 'Unable to register right now.', 'error');
    } finally {
      setSubmittingRsvp(false);
      setTurnstileToken('');
      setTurnstileResetSignal((n) => n + 1);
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

  const selectedCap = Number(effectiveEvent?.capacity || 0);
  const selectedReg = Number(effectiveEvent?.registeredCount || 0);
  const selectedIsFull = selectedCap > 0 && selectedReg >= selectedCap;

  if (effectiveEvent) {
    const rawDetailImg = (effectiveEvent.coverImage || effectiveEvent.image || '').trim();
    const detailImg = rawDetailImg ? (rawDetailImg.startsWith('uploads/') ? `/${rawDetailImg}` : rawDetailImg) : null;

    return (
      <div className="pb-20">
        <section className="bg-slate-900 text-white py-12 border-b border-slate-800">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <button
              type="button"
              onClick={closeEventModal}
              className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <span>← Back to Events Calendar</span>
            </button>
            <p className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
              {effectiveEvent.category} · {effectiveEvent.status}
            </p>
            <h1 className="text-2xl sm:text-4xl font-serif font-bold text-white leading-tight text-balance">
              {effectiveEvent.title}
            </h1>
          </div>
        </section>

        <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
          {detailImg && (
            <figure itemScope itemType="https://schema.org/ImageObject" className="w-full">
              <meta itemProp="name" content={effectiveEvent.title} />
              <div className="rounded-2xl overflow-hidden bg-slate-100 flex items-center justify-center shadow-md">
                <img
                  itemProp="contentUrl"
                  src={detailImg}
                  alt={buildAutoImageAlt({
                    type: 'event',
                    customAlt: effectiveEvent.imageAlt,
                    title: effectiveEvent.title,
                    category: effectiveEvent.category,
                    location: effectiveEvent.location
                  })}
                  title={`${effectiveEvent.title} — NexGen Council`}
                  loading="eager"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={() => {
                    if (jumpedAtRef.current && Date.now() - jumpedAtRef.current < 1500) {
                      registrationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  onError={(e) => {
                    const container = e.currentTarget.closest('figure');
                    if (container) container.style.display = 'none';
                  }}
                  className="w-full h-auto block object-contain"
                />
              </div>
              <figcaption itemProp="caption" className="text-xs font-serif italic text-slate-500 mt-2">
                {effectiveEvent.title} — {effectiveEvent.category} ({effectiveEvent.location}) | NexGen Council
              </figcaption>
            </figure>
          )}

          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="space-y-2.5 text-xs text-slate-600 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-900 shrink-0" />
                <span>Date: <strong>{effectiveEvent.date}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-900 shrink-0" />
                <span>Time: <strong>{effectiveEvent.time}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-indigo-900 shrink-0" />
                <span>Location: <strong>{effectiveEvent.location}</strong></span>
              </div>
              {effectiveEvent.showCapacity !== false && (
                <div className="pt-1 border-t border-slate-200">
                  {renderCapacityBlock(effectiveEvent)}
                </div>
              )}
            </div>

            <FormattedText
              content={effectiveEvent.description}
              className="text-sm text-slate-700 leading-relaxed"
            />

            {/* Dynamic Admin-Designed Registration Form or Confirmation */}
            {effectiveEvent.status === 'Upcoming' && (() => {
              const activeForm = resolveEventRegistrationForm(effectiveEvent);
              if (activeForm.enabled === false) {
                return (
                  <div
                    id="registration-section"
                    ref={registrationSectionRef}
                    className="border-t border-slate-200 pt-5 scroll-mt-4"
                  >
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs text-center space-y-1">
                      <p className="font-semibold text-sm text-slate-900">Registration Closed Online</p>
                      <p>Online registration for this gathering is currently paused by the event organizer.</p>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  id="registration-section"
                  ref={registrationSectionRef}
                  className="border-t border-slate-200 pt-5 scroll-mt-4"
                >
                  {rsvpResult ? (
                    <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-3 text-center">
                      <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                      <div className="space-y-1">
                        <p className="font-bold text-sm">
                          {rsvpResult.status === 'waitlisted' ? 'Added to Priority Waitlist' : 'Delegate Registration Confirmed'}
                        </p>
                        <div className="text-left bg-white/80 border border-emerald-200/90 rounded-xl px-4 py-3 max-w-lg mx-auto">
                          <FormattedText
                            content={rsvpResult.message}
                            className="text-xs sm:text-sm text-emerald-950 leading-relaxed [&_strong]:text-emerald-950 [&_h2]:text-emerald-950 [&_h3]:text-emerald-950 [&_ul]:text-emerald-900 [&_ol]:text-emerald-900"
                          />
                        </div>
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

                      {rsvpResult.status === 'ok' && rsvpResult.linkedMeeting && (
                        <div className="mt-3 p-4 rounded-2xl bg-slate-900 text-white text-left space-y-2.5 border border-slate-800 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Video className="w-4 h-4 text-amber-400 shrink-0" />
                              <span className="font-serif font-bold text-sm">{rsvpResult.linkedMeeting.title}</span>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                              {rsvpResult.linkedMeeting.status || 'Online Room'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Your Delegate Pass <code className="font-mono text-amber-300">{rsvpResult.code}</code> is verified for this online session.{' '}
                            {(rsvpResult.linkedMeeting.minAttendanceMinutes ?? 5) > 0
                              ? `Attend at least ${rsvpResult.linkedMeeting.minAttendanceMinutes ?? 5} minutes in the live meeting to earn your Official E-Certificate automatically.`
                              : 'Your Official E-Certificate is generated automatically once you join the live session.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                if (rsvpResult.code) {
                                  sessionStorage.setItem('nexgen_event_pass_prefill', rsvpResult.code);
                                }
                              } catch {}
                              setActivePage('room', rsvpResult.linkedMeeting!.meetingCode);
                            }}
                            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer transition-colors"
                          >
                            <Video className="w-4 h-4" />
                            <span>Join Linked Online Session</span>
                          </button>
                        </div>
                      )}

                      {rsvpResult.certificate ? (
                        <div className="mt-3 p-4 rounded-2xl bg-[#FBF9F5] border border-[#B88A28]/45 text-left space-y-3 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-[#162A4D] text-[#D4AF37] flex items-center justify-center shrink-0">
                                <Award className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-[10px] font-bold uppercase tracking-widest text-[#B88A28]">
                                  Official Event E-Certificate Ready
                                </p>
                                <p className="font-serif font-bold text-sm text-[#162A4D]">
                                  Certificate of {rsvpResult.certificate.certificateType} · {rsvpResult.certificate.roleLabel}
                                </p>
                              </div>
                            </div>
                            <code className="text-[11px] font-mono font-bold text-[#162A4D] bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                              {rsvpResult.certificate.certificateCode}
                            </code>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveCertificate(rsvpResult.certificate!)}
                              className="px-4 py-2.5 rounded-xl bg-[#162A4D] hover:bg-[#1E3A8A] text-white font-bold text-xs inline-flex items-center gap-2 cursor-pointer shadow-xs transition-colors"
                            >
                              <Award className="w-4 h-4 text-[#D4AF37]" />
                              <span>View &amp; Download Official E-Certificate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  sessionStorage.setItem(
                                    'nexgen_track_prefill_code',
                                    rsvpResult.certificate!.certificateCode
                                  );
                                } catch {
                                  // ignore storage errors
                                }
                                setActivePage('track');
                              }}
                              className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-[#162A4D] border border-slate-200 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Verify on Portal</span>
                            </button>
                          </div>
                        </div>
                      ) : rsvpResult.code && rsvpResult.status === 'ok' ? (
                        <div className="pt-2 space-y-2">
                          <p className="text-[11px] text-emerald-900/80 max-w-md mx-auto">
                            {rsvpResult.linkedMeeting
                              ? 'Your Official E-Certificate will unlock automatically after you attend the linked online session and can be downloaded anytime via the Verification Portal.'
                              : 'Your Official E-Certificate will be issued by the Event Coordinator upon check-in or completion and can be downloaded anytime via the Verification Portal.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                sessionStorage.setItem('nexgen_track_prefill_code', rsvpResult.code!);
                              } catch {
                                // ignore storage errors
                              }
                              setActivePage('track');
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/60 text-emerald-950 border border-emerald-300 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <Award className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Track Pass &amp; E-Certificate Status</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : selectedIsFull && !effectiveEvent.waitlistEnabled ? (
                    <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs text-center space-y-1">
                      <p className="font-semibold text-sm">Delegate Capacity Reached</p>
                      <p>All {selectedCap} seats for this session are currently filled.</p>
                    </div>
                  ) : (
                    <form onSubmit={handleRsvpSubmit} className="space-y-4">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-indigo-800 shrink-0" />
                          <h2 className="text-base font-serif font-bold text-slate-900">
                            {selectedIsFull && effectiveEvent.waitlistEnabled
                              ? 'Session Full — Join Priority Waitlist'
                              : activeForm.formTitle || 'Delegate Registration Form'}
                          </h2>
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

                      <TurnstileWidget
                        action="event_rsvp"
                        size="compact"
                        onTokenChange={setTurnstileToken}
                        resetSignal={turnstileResetSignal}
                        onStatusChange={(s) => setTurnstileStrictRequired(s.serverConfigured)}
                      />

                      <button
                        type="submit"
                        disabled={submittingRsvp}
                        className="w-full py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                      >
                        {submittingRsvp
                          ? 'Recording Registration...'
                          : selectedIsFull && effectiveEvent.waitlistEnabled
                          ? 'Join Event Waitlist'
                          : activeForm.submitButtonLabel || 'Confirm Delegate Registration'}
                      </button>
                    </form>
                  )}
                </div>
              );
            })()}
          </div>
        </article>

        {activeCertificate && (
          <EventCertificateModal
            certificate={activeCertificate}
            isAdmin={false}
            onClose={() => setActiveCertificate(null)}
          />
        )}
      </div>
    );
  }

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
                <article className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-lg transition-all flex flex-col">
                  {evtCover && (
                    <figure
                      itemScope
                      itemType="https://schema.org/ImageObject"
                      onClick={() => openEventModal(evt)}
                      className="w-full overflow-hidden bg-slate-100 relative flex items-center justify-center cursor-pointer group m-0"
                    >
                      <meta itemProp="name" content={evt.title} />
                      <img
                        itemProp="contentUrl"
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
                          const container = e.currentTarget.closest('figure');
                          if (container) container.style.display = 'none';
                        }}
                        className="w-full h-auto block object-contain group-hover:scale-[1.02] transition-transform duration-500"
                      />
                      <figcaption itemProp="caption" className="sr-only">
                        {evt.title} — {evt.category} | NexGen Council
                      </figcaption>
                    </figure>
                  )}

                  <div className="p-6 flex flex-col space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold text-indigo-950">
                          {evt.category}
                        </span>
                        <span className="flex items-center gap-1.5 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-amber-600" />
                          {!/^\d{4}-\d{2}-\d{2}/.test((evt.date || '').trim()) ||
                          Number.isNaN(new Date(evt.date).getTime())
                            ? evt.date
                            : new Date(evt.date).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric'
                              })}
                        </span>
                      </div>

                      <h3 className="font-serif font-bold text-lg text-slate-900 leading-snug">
                        {evt.title}
                      </h3>

                      <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                        {stripRichTextToPlain(evt.description)}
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
                </article>
              );
            }}
          />
        )}
      </section>
    </div>
  );
};
