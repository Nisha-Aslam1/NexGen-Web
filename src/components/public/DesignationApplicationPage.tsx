import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import {
  MapPin,
  Briefcase,
  User,
  Mail,
  Phone,
  Link2,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Send,
  AlertCircle,
  Copy,
  Check,
  Search,
  Sparkles,
  FileText,
  Printer,
  ArrowRight,
  RotateCcw,
  Users,
  Lightbulb,
  Target,
  Award,
  X,
  Clock,
  ChevronDown
} from 'lucide-react';
import { BrandedSelect } from '../shared/BrandedSelect.tsx';
import { ApplicationReceiptDocument } from '../shared/ApplicationReceiptDocument.tsx';
import type { DesignationApplicationStatus, DesignationConfig, DesignationTrack } from '../../types.ts';
import {
  PAKISTAN_CITIES,
  DESIGNATION_STATUS_META,
  designationApplicationSchema,
  isRestrictedDesignationTitle
} from '../../lib/designations.ts';
import { TurnstileWidget } from '../shared/TurnstileWidget.tsx';

const DRAFT_STORAGE_KEY = 'nexgen_designation_app_draft_v1';

interface FormState {
  fullName: string;
  phone: string;
  email: string;
  citySelection: string;
  customCity: string;
  socialProfile: string;
  track: DesignationTrack;
  designation: string;
  yearsExperience: string;
  experienceDetails: string;
  reasons: string;
  proposedChanges: string;
  teamLeadershipPlan: string;
  additionalDetails: string;
  consentAccepted: boolean;
  website: string; // honeypot
}

const INITIAL_FORM: FormState = {
  fullName: '',
  phone: '',
  email: '',
  citySelection: '',
  customCity: '',
  socialProfile: '',
  track: 'city',
  designation: '',
  yearsExperience: '',
  experienceDetails: '',
  reasons: '',
  proposedChanges: '',
  teamLeadershipPlan: '',
  additionalDetails: '',
  consentAccepted: false,
  website: ''
};

interface SubmissionReceipt {
  referenceCode: string;
  designation: string;
  track: DesignationTrack;
  city: string;
  fullName: string;
  email: string;
  phone?: string;
  createdAt: string;
}

const STEPS = [
  { id: 1, title: 'Track & Role', subtitle: 'Select eligible position' },
  { id: 2, title: 'Personal Info', subtitle: 'Contact & chapter city' },
  { id: 3, title: 'Screening', subtitle: '4 leadership questions' },
  { id: 4, title: 'Review & Submit', subtitle: 'Confirm & send application' }
];

export const DesignationApplicationPage: React.FC = () => {
  const { addToast, setActivePage, settings } = useApp();
  const orgName = settings?.organizationName || 'NexGen Women Empowerment & Youth Leadership Council';

  useDocumentSEO({
    title: 'Apply for Leadership & Designation | NexGen Council',
    description:
      'Apply for City-Wise Leadership (City President, Vice President, City Manager) or Core Organizational Designations at NexGen Women & Youth Leadership Council.',
    canonicalPath: '/apply'
  });

  const [step, setStep] = useState<number>(1);
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [catalog, setCatalog] = useState<DesignationConfig[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [citySearch, setCitySearch] = useState<string>('');
  const [cityDropdownOpen, setCityDropdownOpen] = useState<boolean>(false);
  const cityContainerRef = useRef<HTMLDivElement | null>(null);
  const [roleSearch, setRoleSearch] = useState<string>('');
  const [draftRestored, setDraftRestored] = useState<boolean>(false);

  // Public status lookup modal state
  const [trackOpen, setTrackOpen] = useState<boolean>(false);
  const [trackCode, setTrackCode] = useState<string>('');
  const [trackLoading, setTrackLoading] = useState<boolean>(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<{
    referenceCode: string;
    designation: string;
    track: DesignationTrack;
    city: string;
    status: DesignationApplicationStatus;
    createdAt: string;
    updatedAt: string;
  } | null>(null);

  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState<number>(0);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<{
    message: string;
    isDuplicate?: boolean;
    referenceCode?: string;
  } | null>(null);
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null);
  const [copiedRef, setCopiedRef] = useState<boolean>(false);

  // Restore saved draft from localStorage once on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const safeForm: FormState = {
          ...INITIAL_FORM,
          ...parsed,
          consentAccepted: false,
          website: ''
        };
        if (safeForm.designation && isRestrictedDesignationTitle(safeForm.designation)) {
          safeForm.designation = '';
        }
        const hasProgress = Boolean(
          safeForm.fullName ||
            safeForm.email ||
            safeForm.designation ||
            safeForm.experienceDetails ||
            safeForm.reasons
        );
        if (hasProgress) {
          setForm(safeForm);
          setDraftRestored(true);
        }
      }
    } catch {
      // Ignore invalid stored draft
    }
  }, []);

  // Auto-save draft while typing (never saves honeypot or consent)
  useEffect(() => {
    if (receipt) return;
    const hasProgress = Boolean(
      form.fullName ||
        form.phone ||
        form.email ||
        form.designation ||
        form.citySelection ||
        form.experienceDetails ||
        form.reasons ||
        form.proposedChanges ||
        form.teamLeadershipPlan ||
        form.additionalDetails
    );
    if (!hasProgress) return;
    const timer = window.setTimeout(() => {
      try {
        const { website: _w, consentAccepted: _c, ...toSave } = form;
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(toSave));
      } catch {
        // Storage quota or privacy mode
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [form, receipt]);

  // Close city dropdown on outside click or Escape key
  useEffect(() => {
    if (!cityDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (cityContainerRef.current && !cityContainerRef.current.contains(e.target as Node)) {
        setCityDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCityDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [cityDropdownOpen]);

  useEffect(() => {
    let active = true;
    setLoadingCatalog(true);
    setCatalogError(null);
    fetch('/api/designations')
      .then(async res => {
        if (!res.ok) throw new Error('Unable to load open designations.');
        return res.json();
      })
      .then(data => {
        if (!active) return;
        const rawList: DesignationConfig[] = Array.isArray(data?.designations) ? data.designations : [];
        // Defense-in-depth UI filter ensuring restricted roles never appear
        const safeList = rawList.filter(
          d => d.isActive && !d.isRestricted && !isRestrictedDesignationTitle(d.title)
        );
        setCatalog(safeList);
      })
      .catch(err => {
        if (!active) return;
        setCatalogError(err?.message || 'Could not load designations.');
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cityRoles = useMemo(() => catalog.filter(d => d.track === 'city'), [catalog]);
  const coreRoles = useMemo(() => catalog.filter(d => d.track === 'core'), [catalog]);
  const currentTrackRoles = form.track === 'city' ? cityRoles : coreRoles;
  const visibleTrackRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return currentTrackRoles;
    return currentTrackRoles.filter(
      r => r.title.toLowerCase().includes(q) || (r.description || '').toLowerCase().includes(q)
    );
  }, [currentTrackRoles, roleSearch]);

  const effectiveCity =
    form.citySelection === '__custom__' ? form.customCity.trim() : form.citySelection.trim();

  const filteredCities = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    if (!q) return PAKISTAN_CITIES;
    return PAKISTAN_CITIES.filter(c => c.toLowerCase().includes(q));
  }, [citySearch]);

  const handleClearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {}
    setForm(INITIAL_FORM);
    setDraftRestored(false);
    setFieldErrors({});
    setStep(1);
    addToast('Saved draft cleared.', 'info');
  };

  const performStatusLookup = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) {
      setTrackError('Please enter your NGX reference code.');
      return;
    }
    setTrackLoading(true);
    setTrackError(null);
    setTrackResult(null);
    try {
      const res = await fetch(`/api/designation-applications/track/${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not find that application.');
      setTrackResult(data);
    } catch (err: any) {
      setTrackError(err?.message || 'Unable to look up status right now.');
    } finally {
      setTrackLoading(false);
    }
  };

  const handleLookupStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    await performStatusLookup(trackCode);
  };

  const clearFieldError = (field: string) => {
    setFieldErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const buildPayload = () => ({
    fullName: form.fullName,
    phone: form.phone,
    email: form.email,
    city: effectiveCity,
    socialProfile: form.socialProfile,
    track: form.track,
    designation: form.designation,
    yearsExperience: form.yearsExperience,
    experienceDetails: form.experienceDetails,
    reasons: form.reasons,
    proposedChanges: form.proposedChanges,
    teamLeadershipPlan: form.teamLeadershipPlan,
    additionalDetails: form.additionalDetails,
    consentAccepted: form.consentAccepted,
    website: form.website
  });

  const validateStep = (targetStep: number): boolean => {
    const parsed = designationApplicationSchema.safeParse(buildPayload());
    const errs: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || 'form');
        if (!errs[key]) errs[key] = issue.message;
      }
    }

    const stepKeys: Record<number, string[]> = {
      1: ['track', 'designation'],
      2: ['fullName', 'phone', 'email', 'city', 'socialProfile'],
      3: ['yearsExperience', 'experienceDetails', 'reasons', 'proposedChanges', 'teamLeadershipPlan'],
      4: ['additionalDetails', 'consentAccepted']
    };

    const relevant: Record<string, string> = {};
    for (const k of stepKeys[targetStep] || []) {
      if (errs[k]) relevant[k] = errs[k];
    }

    if (Object.keys(relevant).length > 0) {
      setFieldErrors(prev => ({ ...prev, ...relevant }));
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) {
      addToast('Please complete the highlighted required fields before continuing.', 'error');
      return;
    }
    setStep(s => Math.min(4, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBack = () => {
    setStep(s => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const parsed = designationApplicationSchema.safeParse(buildPayload());
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);

      // Jump user to earliest step with an error
      const firstErrKey = Object.keys(nextErrors)[0];
      if (['track', 'designation'].includes(firstErrKey)) setStep(1);
      else if (['fullName', 'phone', 'email', 'city', 'socialProfile'].includes(firstErrKey)) setStep(2);
      else if (['yearsExperience', 'experienceDetails', 'reasons', 'proposedChanges', 'teamLeadershipPlan'].includes(firstErrKey)) setStep(3);

      addToast(parsed.error.issues[0]?.message || 'Please fix the highlighted fields.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/designation-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...parsed.data,
          cfTurnstileToken: turnstileToken || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
          const flat: Record<string, string> = {};
          for (const [k, v] of Object.entries(data.fieldErrors)) {
            if (Array.isArray(v) && v[0]) flat[k] = String(v[0]);
          }
          setFieldErrors(flat);
        }
        setTurnstileResetSignal(s => s + 1);
        const errMsg = data?.error || 'Submission failed. Please try again.';
        setSubmitError({
          message: errMsg,
          isDuplicate: res.status === 409 || Boolean(data?.duplicate),
          referenceCode: typeof data?.referenceCode === 'string' ? data.referenceCode : undefined
        });
        addToast(errMsg, 'error');
        return;
      }

      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {}
      setDraftRestored(false);
      setReceipt({
        referenceCode: data.referenceCode,
        designation: data.designation || parsed.data.designation,
        track: data.track || parsed.data.track,
        city: data.city || parsed.data.city,
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        createdAt: data.createdAt || new Date().toISOString()
      });
      addToast('Leadership application submitted successfully!', 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setSubmitError({ message: err?.message || 'Unable to submit application right now.' });
      addToast(err?.message || 'Could not submit application.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyRef = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.referenceCode);
      setCopiedRef(true);
      addToast('Reference ID copied to clipboard.', 'success');
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      addToast('Please copy the reference code manually.', 'info');
    }
  };

  const handleStartNew = () => {
    setForm(INITIAL_FORM);
    setFieldErrors({});
    setReceipt(null);
    setSubmitError(null);
    setCitySearch('');
    setStep(1);
    setTurnstileResetSignal(s => s + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Confirmation Screen
  if (receipt) {
    return (
      <div className="min-h-[75vh] py-12 sm:py-16 px-4 sm:px-6 lg:px-8 bg-slate-50 print:min-h-0 print:py-0 print:px-0 print:bg-white">
        <ApplicationReceiptDocument
          receiptTypeLabel="Official Designation Receipt"
          heading="Leadership & Designation Application Receipt"
          referenceCode={receipt.referenceCode}
          applicantName={receipt.fullName}
          statusLabel="Pending Committee Review"
          submittedAt={receipt.createdAt}
          organizationName={orgName}
          contactEmail={settings?.contactEmail}
          contactPhone={settings?.contactPhone}
          officeAddress={settings?.officeAddress}
          fields={[
            { label: 'Applicant Full Name', value: receipt.fullName },
            { label: 'Applied Designation', value: receipt.designation },
            {
              label: 'Designation Track',
              value: receipt.track === 'city' ? 'City-Wise Leadership' : 'Core / Organizational Team'
            },
            { label: 'City / Chapter', value: receipt.city },
            { label: 'Email Address', value: receipt.email },
            { label: 'WhatsApp / Phone', value: receipt.phone || 'Provided on file' }
          ]}
          nextStepsNote="Save this receipt and your Reference ID above. Our executive review committee carefully screens all applications and contacts shortlisted candidates via WhatsApp and email. You can check live status anytime on nexgencouncil.bond/track."
        />
        <div className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-xs p-6 sm:p-10 space-y-6 print:hidden">
          <div className="text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700">
              Application Received
            </p>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-slate-900">
              Thank You, {receipt.fullName}!
            </h1>
            <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
              Your leadership application for <strong>{receipt.designation}</strong> ({receipt.city}) has been recorded and sent to the {orgName} review panel.
            </p>
          </div>

          <div className="bg-indigo-950 text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-center sm:text-left">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-300">
                Application Reference ID
              </p>
              <p className="text-2xl sm:text-3xl font-mono font-bold tracking-wider mt-1 select-all">
                {receipt.referenceCode}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyRef}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {copiedRef ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedRef ? 'Copied' : 'Copy Reference ID'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block font-medium">Designation Track</span>
              <span className="text-slate-900 font-semibold mt-0.5 block">
                {receipt.track === 'city' ? 'City-Wise Leadership' : 'Core / Organizational Team'}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block font-medium">Applied Role</span>
              <span className="text-slate-900 font-semibold mt-0.5 block">{receipt.designation}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block font-medium">City / Chapter</span>
              <span className="text-slate-900 font-semibold mt-0.5 block">{receipt.city}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block font-medium">Confirmation Email</span>
              <span className="text-slate-900 font-semibold mt-0.5 block truncate">{receipt.email}</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 leading-relaxed">
            <strong>Next steps:</strong> Save your Reference ID above. Our executive review committee screens all applications carefully and reaches out to shortlisted candidates via WhatsApp and email.
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-950 hover:bg-indigo-100 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Save / Print Receipt (PDF)</span>
            </button>
            <button
              type="button"
              onClick={handleStartNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Apply for Another Role</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold cursor-pointer"
            >
              <span>Return to Home</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      {/* Header Hero */}
      <section className="bg-indigo-950 text-white pt-10 sm:pt-14 pb-16 px-4 sm:px-6 lg:px-8 border-b border-indigo-900">
        <div className="max-w-4xl mx-auto text-center space-y-3">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-amber-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Leadership &amp; Designation Intake</span>
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-serif font-bold tracking-tight leading-tight">
            Apply for a Council Designation
          </h1>
          <p className="text-sm sm:text-base text-indigo-100/90 max-w-2xl mx-auto leading-relaxed">
            Step forward to lead a local chapter or drive core operations across NexGen Women &amp; Youth Leadership Council. Complete all four short sections below.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                setTrackError(null);
                setTrackResult(null);
                setTrackOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Clock className="w-3.5 h-3.5 text-amber-300" />
              <span>Already applied? Check Application Status</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Form Container */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 space-y-6">
        {/* Progress Stepper */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STEPS.map(item => {
              const active = step === item.id;
              const completed = step > item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id < step) {
                      setStep(item.id);
                    } else if (item.id === step + 1 && validateStep(step)) {
                      setStep(item.id);
                    }
                  }}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-indigo-950 text-white border-indigo-950'
                      : completed
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200 cursor-pointer hover:bg-emerald-100/60'
                        : 'bg-slate-50 text-slate-500 border-slate-200 cursor-default'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      active
                        ? 'bg-amber-400 text-slate-950'
                        : completed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {completed ? <Check className="w-4 h-4" /> : item.id}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{item.title}</div>
                    <div
                      className={`text-[10px] truncate ${
                        active ? 'text-indigo-200' : completed ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 sm:p-8 space-y-6">
          {/* Honeypot Anti-Spam Input */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="hp_website">Website</label>
            <input
              id="hp_website"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={e => setForm(prev => ({ ...prev, website: e.target.value }))}
            />
          </div>

          {submitError && (
            <div
              className={`p-4 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                submitError.isDuplicate
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    submitError.isDuplicate ? 'text-amber-700' : 'text-rose-600'
                  }`}
                />
                <div className="space-y-0.5">
                  {submitError.isDuplicate && (
                    <p className="font-bold text-indigo-950">Existing Application Found</p>
                  )}
                  <p className="leading-relaxed">{submitError.message}</p>
                </div>
              </div>
              {submitError.isDuplicate && (
                <button
                  type="button"
                  onClick={() => {
                    setTrackOpen(true);
                    setTrackError(null);
                    setTrackResult(null);
                    if (submitError.referenceCode) {
                      setTrackCode(submitError.referenceCode);
                      void performStatusLookup(submitError.referenceCode);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-amber-300 text-xs font-bold shrink-0 cursor-pointer transition-colors whitespace-nowrap"
                >
                  Check Application Status
                </button>
              )}
            </div>
          )}

          {/* STEP 1: TRACK & ROLE SELECTION */}
          {step === 1 && (
            <div className="space-y-6">
              {draftRestored && (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950">
                  <span>We restored your saved draft automatically so you can pick up where you left off.</span>
                  <button
                    type="button"
                    onClick={handleClearDraft}
                    className="font-bold text-indigo-800 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Clear Draft
                  </button>
                </div>
              )}
              <div>
                <h2 className="text-xl font-serif font-bold text-slate-900">1. Choose Designation Track &amp; Role</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Select whether you are applying to lead a City Chapter or a Core Organizational team function.
                </p>
              </div>

              {/* Track Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setForm(prev => ({ ...prev, track: 'city', designation: '' }));
                    clearFieldError('designation');
                  }}
                  className={`p-5 rounded-2xl border-2 text-left transition-all cursor-pointer flex items-start gap-3.5 ${
                    form.track === 'city'
                      ? 'border-indigo-950 bg-indigo-50/70'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      form.track === 'city' ? 'bg-indigo-950 text-amber-300' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">City-Wise Designation</div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      City President, City Vice President, or City Manager leading a local chapter.
                    </p>
                    <span className="inline-block mt-2 text-[11px] font-semibold text-indigo-800">
                      {cityRoles.length} open role{cityRoles.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setForm(prev => ({ ...prev, track: 'core', designation: '' }));
                    clearFieldError('designation');
                  }}
                  className={`p-5 rounded-2xl border-2 text-left transition-all cursor-pointer flex items-start gap-3.5 ${
                    form.track === 'core'
                      ? 'border-indigo-950 bg-indigo-50/70'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      form.track === 'core' ? 'bg-indigo-950 text-amber-300' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Briefcase className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Organizational / Team Track</div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Event Manager, Chapter Coordinator, Operations, Outreach, Program, Finance &amp; HR roles.
                    </p>
                    <span className="inline-block mt-2 text-[11px] font-semibold text-indigo-800">
                      {coreRoles.length} open role{coreRoles.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </button>
              </div>

              {/* Dynamic Designation Selector */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-800" htmlFor="designation-select">
                  Select Designation <span className="text-rose-500">*</span>
                </label>

                {loadingCatalog ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[1, 2, 3, 4].map(n => (
                      <div key={n} className="h-20 rounded-2xl bg-slate-100 animate-pulse border border-slate-200" />
                    ))}
                  </div>
                ) : catalogError ? (
                  <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {catalogError}
                  </div>
                ) : currentTrackRoles.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
                    No roles are currently open on this track. Please check the other track or check back soon.
                  </div>
                ) : (
                  <>
                    <BrandedSelect
                      id="designation-select"
                      value={form.designation}
                      onChange={val => {
                        setForm(prev => ({ ...prev, designation: val }));
                        clearFieldError('designation');
                      }}
                      options={currentTrackRoles.map(role => ({
                        value: role.title,
                        label: role.title,
                        description: role.description,
                        badge: role.track === 'city' ? 'City' : 'Core'
                      }))}
                      placeholder={`Choose a ${form.track === 'city' ? 'City-Wise' : 'Core / Organizational'} role`}
                      searchable={currentTrackRoles.length > 4}
                      searchPlaceholder="Search open designations..."
                      error={Boolean(fieldErrors.designation)}
                      icon={<Briefcase className="w-4 h-4" />}
                    />

                    {currentTrackRoles.length > 4 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={roleSearch}
                          onChange={e => setRoleSearch(e.target.value)}
                          placeholder="Filter roles by title or responsibility..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {visibleTrackRoles.length === 0 ? (
                        <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                          No roles match &ldquo;{roleSearch}&rdquo;. Try a different keyword.
                        </div>
                      ) : (
                        visibleTrackRoles.map(role => {
                          const selected = form.designation === role.title;
                          return (
                            <button
                              key={role.id}
                              type="button"
                              onClick={() => {
                                setForm(prev => ({ ...prev, designation: role.title }));
                                clearFieldError('designation');
                              }}
                              className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                selected
                                  ? 'border-indigo-950 bg-indigo-950 text-white'
                                  : 'border-slate-200 hover:border-indigo-300 bg-slate-50/70 text-slate-900'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold">{role.title}</span>
                                {selected && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                              </div>
                              {role.description && (
                                <p
                                  className={`text-[11px] mt-1 leading-relaxed ${
                                    selected ? 'text-indigo-100' : 'text-slate-500'
                                  }`}
                                >
                                  {role.description}
                                </p>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {fieldErrors.designation && (
                  <p className="text-xs text-rose-600 font-medium flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>{fieldErrors.designation}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: PERSONAL & CONTACT INFO */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-serif font-bold text-slate-900">2. Personal &amp; Contact Information</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Provide accurate contact details so our review team can reach you for interviews and onboarding.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-fullname">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Full Name</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="da-fullname"
                    type="text"
                    value={form.fullName}
                    onChange={e => {
                      setForm(prev => ({ ...prev, fullName: e.target.value }));
                      clearFieldError('fullName');
                    }}
                    placeholder="e.g., Ayesha Siddiqui"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                      fieldErrors.fullName ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.fullName && <p className="text-[11px] text-rose-600">{fieldErrors.fullName}</p>}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-phone">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Contact Number / WhatsApp</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="da-phone"
                    type="tel"
                    value={form.phone}
                    onChange={e => {
                      setForm(prev => ({ ...prev, phone: e.target.value }));
                      clearFieldError('phone');
                    }}
                    placeholder="+92 300 1234567"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                      fieldErrors.phone ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.phone && <p className="text-[11px] text-rose-600">{fieldErrors.phone}</p>}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-email">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>Email Address</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="da-email"
                    type="email"
                    value={form.email}
                    onChange={e => {
                      setForm(prev => ({ ...prev, email: e.target.value }));
                      clearFieldError('email');
                    }}
                    placeholder="you@example.com"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                      fieldErrors.email ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.email && <p className="text-[11px] text-rose-600">{fieldErrors.email}</p>}
                </div>

                {/* Searchable City / Chapter Combobox */}
                <div className="space-y-1.5 relative" ref={cityContainerRef}>
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-city-search">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    <span>City / Chapter</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="da-city-search"
                      type="text"
                      value={
                        cityDropdownOpen
                          ? citySearch
                          : form.citySelection === '__custom__'
                            ? 'Other / Custom City'
                            : form.citySelection
                      }
                      onFocus={() => {
                        setCityDropdownOpen(true);
                        setCitySearch('');
                      }}
                      onChange={e => {
                        setCitySearch(e.target.value);
                        setCityDropdownOpen(true);
                      }}
                      placeholder="Search or select city..."
                      className={`w-full pl-9 pr-10 py-2.5 rounded-xl border text-sm font-medium transition-all focus:outline-none ${
                        cityDropdownOpen
                          ? 'bg-white border-indigo-950 ring-2 ring-indigo-950/15 shadow-sm'
                          : fieldErrors.city
                            ? 'bg-white border-rose-400'
                            : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/20 shadow-2xs'
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none w-6 h-6 rounded-lg flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 transition-colors ${
                        cityDropdownOpen ? 'bg-indigo-950 text-amber-300' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${cityDropdownOpen ? 'rotate-180' : ''}`}
                      />
                    </span>
                  </div>
                  {cityDropdownOpen && (
                    <div className="absolute z-30 left-0 right-0 mt-1.5 rounded-2xl bg-white border border-indigo-950/15 shadow-xl shadow-indigo-950/12 overflow-hidden">
                      <div
                        aria-hidden="true"
                        className="h-0.5 w-full bg-gradient-to-r from-indigo-950 via-amber-400 to-indigo-950"
                      />
                      <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
                        {filteredCities.map(city => {
                          const selected = form.citySelection === city;
                          return (
                            <button
                              key={city}
                              type="button"
                              onClick={() => {
                                setForm(prev => ({ ...prev, citySelection: city, customCity: '' }));
                                setCityDropdownOpen(false);
                                clearFieldError('city');
                              }}
                              className={`w-full flex items-center justify-between text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-indigo-950 text-white font-semibold shadow-xs'
                                  : 'hover:bg-indigo-50/80 text-slate-800'
                              }`}
                            >
                              <span>{city}</span>
                              {selected && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setForm(prev => ({
                              ...prev,
                              citySelection: '__custom__',
                              customCity: citySearch.trim()
                            }));
                            setCityDropdownOpen(false);
                            clearFieldError('city');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-indigo-900 bg-indigo-50/60 hover:bg-indigo-100/80 border-t border-slate-100 mt-1 cursor-pointer transition-colors"
                        >
                          + Other / Custom City{citySearch.trim() ? `: "${citySearch.trim()}"` : ''}
                        </button>
                      </div>
                    </div>
                  )}
                  {form.citySelection === '__custom__' && (
                    <input
                      type="text"
                      value={form.customCity}
                      onChange={e => {
                        setForm(prev => ({ ...prev, customCity: e.target.value }));
                        clearFieldError('city');
                      }}
                      placeholder="Enter your city / chapter name"
                      className="w-full mt-2 px-3.5 py-2 rounded-xl border border-indigo-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    />
                  )}
                  {fieldErrors.city && <p className="text-[11px] text-rose-600">{fieldErrors.city}</p>}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-social">
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>LinkedIn / Portfolio / Social Handle</span>
                  <span className="text-[11px] font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="da-social"
                  type="text"
                  value={form.socialProfile}
                  onChange={e => {
                    setForm(prev => ({ ...prev, socialProfile: e.target.value }));
                    clearFieldError('socialProfile');
                  }}
                  placeholder="https://linkedin.com/in/your-profile or @username"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                    fieldErrors.socialProfile ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.socialProfile && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.socialProfile}</p>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: SCREENING QUESTIONS */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-serif font-bold text-slate-900">3. Leadership Screening Questions</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Applying for <strong>{form.designation || 'your selected role'}</strong>. Please answer all four questions thoughtfully (minimum 20 characters each).
                </p>
              </div>

              {/* Optional Years of Experience */}
              <div className="sm:w-64 space-y-1.5">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-years">
                  <Award className="w-3.5 h-3.5 text-slate-400" />
                  <span>Years of Relevant Experience</span>
                  <span className="text-[11px] font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="da-years"
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={form.yearsExperience}
                  onChange={e => {
                    setForm(prev => ({ ...prev, yearsExperience: e.target.value }));
                    clearFieldError('yearsExperience');
                  }}
                  placeholder="e.g., 2"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
                {fieldErrors.yearsExperience && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.yearsExperience}</p>
                )}
              </div>

              {/* Q1 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-exp">
                    <Briefcase className="w-3.5 h-3.5 text-indigo-700" />
                    <span>1. Do you have prior experience relevant to this designation? Share details.</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-semibold shrink-0 tabular-nums ${form.experienceDetails.trim().length >= 20 ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {form.experienceDetails.trim().length >= 20 ? '✓ Ready' : `${Math.max(0, 20 - form.experienceDetails.trim().length)} more`} · {form.experienceDetails.length}/3000
                  </span>
                </div>
                <textarea
                  id="da-exp"
                  rows={4}
                  maxLength={3000}
                  value={form.experienceDetails}
                  onChange={e => {
                    setForm(prev => ({ ...prev, experienceDetails: e.target.value }));
                    clearFieldError('experienceDetails');
                  }}
                  placeholder="Describe societies, chapters, community initiatives, campaigns, or leadership projects you have led or supported..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                    fieldErrors.experienceDetails ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.experienceDetails && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.experienceDetails}</p>
                )}
              </div>

              {/* Q2 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-reasons">
                    <Target className="w-3.5 h-3.5 text-indigo-700" />
                    <span>2. Why do you want to take on this designation?</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-semibold shrink-0 tabular-nums ${form.reasons.trim().length >= 20 ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {form.reasons.trim().length >= 20 ? '✓ Ready' : `${Math.max(0, 20 - form.reasons.trim().length)} more`} · {form.reasons.length}/3000
                  </span>
                </div>
                <textarea
                  id="da-reasons"
                  rows={4}
                  maxLength={3000}
                  value={form.reasons}
                  onChange={e => {
                    setForm(prev => ({ ...prev, reasons: e.target.value }));
                    clearFieldError('reasons');
                  }}
                  placeholder="Share your motivation, values, and what draws you to serve in this specific role at NexGen..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                    fieldErrors.reasons ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.reasons && <p className="text-[11px] text-rose-600">{fieldErrors.reasons}</p>}
              </div>

              {/* Q3 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-changes">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                    <span>3. If you had to make changes within NexGen, what would you change and why?</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-semibold shrink-0 tabular-nums ${form.proposedChanges.trim().length >= 20 ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {form.proposedChanges.trim().length >= 20 ? '✓ Ready' : `${Math.max(0, 20 - form.proposedChanges.trim().length)} more`} · {form.proposedChanges.length}/3000
                  </span>
                </div>
                <textarea
                  id="da-changes"
                  rows={4}
                  maxLength={3000}
                  value={form.proposedChanges}
                  onChange={e => {
                    setForm(prev => ({ ...prev, proposedChanges: e.target.value }));
                    clearFieldError('proposedChanges');
                  }}
                  placeholder="Propose practical improvements, new initiatives, operational workflows, or ways to strengthen member impact..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                    fieldErrors.proposedChanges ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.proposedChanges && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.proposedChanges}</p>
                )}
              </div>

              {/* Q4 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5" htmlFor="da-team">
                    <Users className="w-3.5 h-3.5 text-emerald-700" />
                    <span>4. How will you lead, align, and support your team?</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-semibold shrink-0 tabular-nums ${form.teamLeadershipPlan.trim().length >= 20 ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {form.teamLeadershipPlan.trim().length >= 20 ? '✓ Ready' : `${Math.max(0, 20 - form.teamLeadershipPlan.trim().length)} more`} · {form.teamLeadershipPlan.length}/3000
                  </span>
                </div>
                <textarea
                  id="da-team"
                  rows={4}
                  maxLength={3000}
                  value={form.teamLeadershipPlan}
                  onChange={e => {
                    setForm(prev => ({ ...prev, teamLeadershipPlan: e.target.value }));
                    clearFieldError('teamLeadershipPlan');
                  }}
                  placeholder="Outline your communication style, accountability approach, task delegation, and how you keep volunteers motivated..."
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-300 ${
                    fieldErrors.teamLeadershipPlan ? 'border-rose-400' : 'border-slate-300'
                  }`}
                />
                {fieldErrors.teamLeadershipPlan && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.teamLeadershipPlan}</p>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: ADDITIONAL DETAILS, REVIEW & SUBMIT */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-serif font-bold text-slate-900">4. Additional Details &amp; Final Review</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Double-check your summary below, add any optional notes, and confirm your submission.
                </p>
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-indigo-800" />
                    Application Summary
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-indigo-700 hover:underline font-semibold cursor-pointer"
                  >
                    Edit role
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 block">Track</span>
                    <span className="font-semibold text-slate-900">
                      {form.track === 'city' ? 'City-Wise Leadership' : 'Organizational / Core Team'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Designation</span>
                    <span className="font-semibold text-indigo-950">{form.designation}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Applicant</span>
                    <span className="font-semibold text-slate-900">{form.fullName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">City / Chapter</span>
                    <span className="font-semibold text-slate-900">{effectiveCity}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">WhatsApp / Phone</span>
                    <span className="font-semibold text-slate-900">{form.phone}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Email</span>
                    <span className="font-semibold text-slate-900">{form.email}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800" htmlFor="da-notes">
                    Additional Details / Notes <span className="text-[11px] font-normal text-slate-400">(optional)</span>
                  </label>
                  <span className="text-[10px] font-mono text-slate-400">{form.additionalDetails.length}/2000</span>
                </div>
                <textarea
                  id="da-notes"
                  rows={3}
                  maxLength={2000}
                  value={form.additionalDetails}
                  onChange={e => setForm(prev => ({ ...prev, additionalDetails: e.target.value }))}
                  placeholder="Any links to decks, references, availability notes, or extra context you want the review panel to know..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
              </div>

              <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 bg-indigo-50/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentAccepted}
                  onChange={e => {
                    setForm(prev => ({ ...prev, consentAccepted: e.target.checked }));
                    clearFieldError('consentAccepted');
                  }}
                  className="mt-0.5 w-4 h-4 accent-indigo-950 rounded cursor-pointer shrink-0"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  I confirm that all information provided in this application is accurate and complete, and I agree to uphold the{' '}
                  <strong>NexGen Women &amp; Youth Leadership Council Code of Conduct</strong> and safeguarding standards.
                </span>
              </label>
              {fieldErrors.consentAccepted && (
                <p className="text-xs text-rose-600 font-medium">{fieldErrors.consentAccepted}</p>
              )}

              <div className="flex justify-center sm:justify-start">
                <TurnstileWidget
                  action="designation_application"
                  resetSignal={turnstileResetSignal}
                  onTokenChange={setTurnstileToken}
                />
              </div>
            </div>
          )}

          {/* Footer Navigation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>
            ) : (
              <div />
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 px-6 py-3 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <span>Continue</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold cursor-pointer disabled:opacity-60 transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Submitting Application...' : 'Submit Application'}</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Application Status Lookup Modal */}
      {trackOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setTrackOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-serif font-bold text-slate-900">Check Application Status</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter your reference ID (e.g., <span className="font-mono">NGX-2026-1234</span>) to view the latest status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="Close status checker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLookupStatus} className="flex gap-2">
              <input
                type="text"
                value={trackCode}
                onChange={e => setTrackCode(e.target.value.toUpperCase())}
                placeholder="NGX-2026-XXXX"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-xs uppercase focus:outline-none focus:ring-2 focus:ring-indigo-300"
              />
              <button
                type="submit"
                disabled={trackLoading}
                className="px-4 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {trackLoading ? 'Checking...' : 'Check'}
              </button>
            </form>

            {trackError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{trackError}</span>
              </div>
            )}

            {trackResult && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-indigo-950">{trackResult.referenceCode}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                      DESIGNATION_STATUS_META[trackResult.status]?.badgeClass || ''
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        DESIGNATION_STATUS_META[trackResult.status]?.dotClass || ''
                      }`}
                    />
                    {DESIGNATION_STATUS_META[trackResult.status]?.label || trackResult.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-slate-500 block">Designation</span>
                    <span className="font-semibold text-slate-900">{trackResult.designation}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">City / Chapter</span>
                    <span className="font-semibold text-slate-900">{trackResult.city}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Submitted</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {new Date(trackResult.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Last Updated</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {new Date(trackResult.updatedAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
