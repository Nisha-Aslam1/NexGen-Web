import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { useDocumentSEO } from '../../lib/seo.ts';
import { BrandedDatePicker } from '../shared/BrandedDatePicker.tsx';
import { ApplicationReceiptDocument } from '../shared/ApplicationReceiptDocument.tsx';
import {
  User,
  Briefcase,
  Award,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  ChevronRight,
  ChevronLeft,
  Clock,
  Send,
  AlertCircle,
  RotateCcw,
  FileSearch,
  Printer,
  Edit3,
  MessageCircle,
  Building2,
  QrCode,
  Download,
  Upload,
  Receipt,
  Sparkles,
  RefreshCw,
  CreditCard,
  Smartphone,
  Share2,
  ExternalLink,
  X
} from 'lucide-react';
import { PaymentReceiptModal, PrintablePaymentReceiptData } from '../shared/PaymentReceiptModal.tsx';
import { TurnstileWidget } from '../shared/TurnstileWidget.tsx';
import {
  PAKISTAN_PAYMENT_APPS,
  MobileWalletAppOption,
  buildPrefilledMerchantQrPayload,
  buildStaticMerchantQrPayload,
  generateQrDataUrl,
  generateBrandedMerchantQrPng,
  isAndroidDevice,
  buildAndroidPackageIntentUrl
} from '../../lib/merchantQr.ts';

interface MembershipFormData {
  // Step 1: Identity & Chapter Profile
  fullName: string;
  email: string;
  phone: string;
  cnicOrId: string;
  dateOfBirth: string;
  gender: string;
  country: string;
  city: string;
  address: string;
  linkedinUrl: string;

  // Step 2: Academic, Professional & Leadership Profile
  educationLevel: string;
  institutionOrOrg: string;
  profession: string;
  experienceLevel: string;
  competencies: string[];
  competenciesOther: string;
  leadershipTrackRecord: string;

  // Step 3: Membership Tier, Vision & Council Engagement
  membershipTier: string;
  preferredCommittee: string;
  whyJoin: string;
  contributionPlan: string;
  soughtBenefits: string[];
  engagementMode: string;
  monthlyCommitment: string;
  referralSource: string;
  referredBy: string;

  // Step 4: Reference, Pledge & Dossier Review
  emergencyContactName: string;
  emergencyContactPhone: string;
  additionalMessage: string;
  agreedToTerms: boolean;
  confirmedAccurate: boolean;
}

interface PublicPaymentConfig {
  membershipFeeEnabled: boolean;
  membershipFeePkr: number;
  merchantAccountTitle: string;
  merchantTillNumber: string;
  easypaisaNumber: string;
  easypaisaTitle: string;
  nayapayId: string;
  nayapayTitle: string;
  qrImageUrl: string;
  merchantCardImageUrl?: string;
  autoVerifyEnabled: boolean;
  allowPendingSubmission: boolean;
  instructionsText?: string;
}

interface ActiveInvoiceState {
  id: string;
  invoiceNumber: string;
  receiptNumber?: string;
  amountPkr: number;
  channel: string;
  purpose: string;
  status: string;
  transactionId?: string;
  proofImageUrl?: string;
  verificationMethod?: string;
  verifiedAt?: string;
  createdAt?: string;
}

const MEMBERSHIP_DRAFT_STORAGE_KEY = 'nexgen_membership_draft_v1';

const initialFormData: MembershipFormData = {
  fullName: '',
  email: '',
  phone: '',
  cnicOrId: '',
  dateOfBirth: '',
  gender: 'Female',
  country: 'Pakistan',
  city: '',
  address: '',
  linkedinUrl: '',
  educationLevel: "Bachelor's Degree",
  institutionOrOrg: '',
  profession: '',
  experienceLevel: '1 - 3 Years',
  competencies: [],
  competenciesOther: '',
  leadershipTrackRecord: '',
  membershipTier: 'General Member',
  preferredCommittee: 'Women Empowerment & Leadership Wing',
  whyJoin: '',
  contributionPlan: '',
  soughtBenefits: ['30-Day Leadership Series', 'Networking & Alumni Directory'],
  engagementMode: 'Hybrid (In-Person & Virtual)',
  monthlyCommitment: '5 - 10 hours/month',
  referralSource: 'Social Media',
  referredBy: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  additionalMessage: '',
  agreedToTerms: false,
  confirmedAccurate: false
};

export const MEMBERSHIP_TIERS: {
  tier: string;
  badge: string;
  recommendedCommittee: string;
  summary: string;
}[] = [
  {
    tier: 'General Member',
    badge: 'Civic Network · Merit-Based',
    recommendedCommittee: 'Women Empowerment & Leadership Wing',
    summary: 'Open to passionate women and youth seeking workshops, chapter circles, and Member ID credentials.'
  },
  {
    tier: 'Youth Leadership Fellow',
    badge: 'Cohort Track · 5–10 hrs/mo',
    recommendedCommittee: 'Youth Civic & Policy Wing',
    summary: 'Priority placement in flagship leadership series, policy dialogues, and peer mentorship cohorts.'
  },
  {
    tier: 'Chapter Ambassador',
    badge: 'Campus & District Rep',
    recommendedCommittee: 'Regional Chapters & Campus Outreach',
    summary: 'Represent NexGen Council across universities, colleges, and community leadership networks.'
  },
  {
    tier: 'Executive Member',
    badge: 'Mentors & Sector Leaders',
    recommendedCommittee: 'Entrepreneurship & Economic Equity Wing',
    summary: 'For experienced professionals mentoring emerging leaders, guiding strategy, and leading panels.'
  },
  {
    tier: 'Institutional Partner',
    badge: 'Societies & Organizations',
    recommendedCommittee: 'Media, Communications & Publications Wing',
    summary: 'Student societies, NGOs, and community collectives collaborating on joint events and drives.'
  }
];

export const COUNCIL_COMMITTEES = [
  'Women Empowerment & Leadership Wing',
  'Youth Civic & Policy Wing',
  'STEM & Digital Skills Wing',
  'Entrepreneurship & Economic Equity Wing',
  'Community Health & Welfare Wing',
  'Media, Communications & Publications Wing',
  'Regional Chapters & Campus Outreach'
];

const QUICK_CITIES = [
  'Sialkot',
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Multan',
  'Peshawar'
];

const COMPETENCY_OPTIONS = [
  'Strategic Leadership & Governance',
  'Women Empowerment & Mentorship',
  'Policy Research & Civic Advocacy',
  'Community Mobilization & Chapters',
  'STEM & Digital Innovation',
  'Entrepreneurship & Financial Literacy',
  'Public Speaking & Debate',
  'Media, Branding & Publications',
  'Fundraising & Institutional Partnerships',
  'Event & Summit Management'
];

const BENEFIT_OPTIONS = [
  '30-Day Leadership Series',
  'Mentorship & Coaching Circles',
  'Policy Dialogues & Summits',
  'Networking & Alumni Directory',
  'Community Impact Drives',
  'Speaker & Panel Opportunities'
];

const STEP_ITEMS = [
  { num: 1, title: 'Identity', subtitle: 'Profile & Chapter', icon: User },
  { num: 2, title: 'Credentials', subtitle: 'Org & Strengths', icon: Briefcase },
  { num: 3, title: 'Membership', subtitle: 'Tier & Vision', icon: Award },
  { num: 4, title: 'Fee & Submit', subtitle: 'QR Pay & Pledge', icon: ShieldCheck }
];

function loadSavedDraft(): { step: number; formData: MembershipFormData } | null {
  try {
    const raw = localStorage.getItem(MEMBERSHIP_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.formData) return null;
    return {
      step: typeof parsed.step === 'number' && parsed.step >= 1 && parsed.step <= 4 ? parsed.step : 1,
      formData: {
        ...initialFormData,
        ...parsed.formData,
        competencies: Array.isArray(parsed.formData.competencies) ? parsed.formData.competencies : [],
        soughtBenefits:
          Array.isArray(parsed.formData.soughtBenefits) && parsed.formData.soughtBenefits.length > 0
            ? parsed.formData.soughtBenefits
            : initialFormData.soughtBenefits
      }
    };
  } catch {
    return null;
  }
}

export const MembershipForm: React.FC = () => {
  const { addToast, setActivePage, settings } = useApp();
  const initialDraft = useMemo(() => loadSavedDraft(), []);

  const [step, setStep] = useState<number>(() => initialDraft?.step || 1);
  const [formData, setFormData] = useState<MembershipFormData>(() => initialDraft?.formData || initialFormData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<{
    message: string;
    isDuplicate?: boolean;
    referenceCode?: string;
  } | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    referenceCode: string;
    applicationId: string;
    applicantName: string;
    membershipTier: string;
    preferredCommittee: string;
    applicantCity: string;
    payment?: ActiveInvoiceState | null;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [draftRestoredNotice, setDraftRestoredNotice] = useState<boolean>(() => Boolean(initialDraft));

  // Payment Gateway & Invoice States
  const [paymentConfig, setPaymentConfig] = useState<PublicPaymentConfig>({
    membershipFeeEnabled: true,
    membershipFeePkr: 2000,
    merchantAccountTitle: 'NexGen Council / Momna Kokab',
    merchantTillNumber: '992191268',
    easypaisaNumber: '03497100560',
    easypaisaTitle: 'Momna Kokab',
    nayapayId: 'minahil2610@nayapay',
    nayapayTitle: 'Minahil Imran',
    qrImageUrl: '/assets/donation-qr-easypaisa.png',
    merchantCardImageUrl: '/assets/aistudio/WhatsApp_Image_2026-11-25_at_9.04.33_PM_ae4e7388.jpeg',
    autoVerifyEnabled: true,
    allowPendingSubmission: true
  });
  const [paymentInvoice, setPaymentInvoice] = useState<ActiveInvoiceState | null>(null);
  const [paymentChannel, setPaymentChannel] = useState<string>('Easypaisa Merchant QR');
  const [paymentTransactionId, setPaymentTransactionId] = useState<string>('');
  const [paymentProofUrl, setPaymentProofUrl] = useState<string>('');
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [qrViewMode, setQrViewMode] = useState<'prefilled' | 'static' | 'card'>('prefilled');
  const [prefilledQrDataUrl, setPrefilledQrDataUrl] = useState<string>('');
  const [staticQrDataUrl, setStaticQrDataUrl] = useState<string>('');
  const [brandedQrUrl, setBrandedQrUrl] = useState<string>('');
  const [brandedQrFile, setBrandedQrFile] = useState<File | null>(null);
  const [showAppChooser, setShowAppChooser] = useState<boolean>(false);
  const [selectedAppNotice, setSelectedAppNotice] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState<boolean>(false);
  const [verifyingTid, setVerifyingTid] = useState<boolean>(false);
  const [isAutoPolling, setIsAutoPolling] = useState<boolean>(false);
  const [copiedAccountKey, setCopiedAccountKey] = useState<string | null>(null);
  const [receiptModalData, setReceiptModalData] = useState<PrintablePaymentReceiptData | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileStrictRequired, setTurnstileStrictRequired] = useState(false);

  useEffect(() => {
    fetch('/api/payments/public-config')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data && typeof data === 'object') {
          setPaymentConfig(prev => ({ ...prev, ...data }));
        }
      })
      .catch(() => {});
  }, []);

  // Build EMVCo Dynamic Pre-Filled Amount QR + Branded Gallery PNG automatically
  useEffect(() => {
    if (!paymentConfig.membershipFeeEnabled) return;
    let active = true;
    const payload = buildPrefilledMerchantQrPayload({
      amountPkr: paymentConfig.membershipFeePkr,
      merchantTillNumber: paymentConfig.merchantTillNumber,
      merchantTitle: paymentConfig.merchantAccountTitle
    });

    const staticPayload = buildStaticMerchantQrPayload({
      merchantTillNumber: paymentConfig.merchantTillNumber,
      merchantTitle: paymentConfig.merchantAccountTitle
    });

    generateQrDataUrl(payload, 440)
      .then(url => {
        if (active) setPrefilledQrDataUrl(url);
      })
      .catch(() => {});

    generateQrDataUrl(staticPayload, 440)
      .then(url => {
        if (active) setStaticQrDataUrl(url);
      })
      .catch(() => {});

    generateBrandedMerchantQrPng({
      payload,
      amountPkr: paymentConfig.membershipFeePkr,
      tillNumber: paymentConfig.merchantTillNumber,
      merchantTitle: paymentConfig.merchantAccountTitle || 'NexGen Council',
      invoiceNumber: paymentInvoice?.invoiceNumber
    })
      .then(({ dataUrl, file }) => {
        if (active) {
          setBrandedQrUrl(dataUrl);
          setBrandedQrFile(file);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [
    paymentConfig.membershipFeeEnabled,
    paymentConfig.membershipFeePkr,
    paymentConfig.merchantTillNumber,
    paymentConfig.merchantAccountTitle,
    paymentInvoice?.invoiceNumber
  ]);

  // Automatically create/refresh Proforma Invoice when user reaches Step 4
  useEffect(() => {
    if (step !== 4 || submissionResult || !paymentConfig.membershipFeeEnabled) return;
    if (!formData.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) return;

    fetch('/api/payments/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        invoiceId: paymentInvoice?.id,
        payerName: formData.fullName,
        payerEmail: formData.email,
        payerPhone: formData.phone,
        payerCity: formData.city,
        sourceType: 'membership',
        channel: paymentChannel,
        purpose: `Official Membership Fee — ${formData.membershipTier}`
      })
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.invoice) {
          setPaymentInvoice(data.invoice);
        }
      })
      .catch(() => {});
  }, [step, paymentConfig.membershipFeeEnabled, formData.email, formData.membershipTier]);

  // Background polling up to 60s when waiting for email alert verification
  useEffect(() => {
    if (!isAutoPolling || !paymentInvoice?.id || !paymentTransactionId.trim()) return;
    if (paymentInvoice.status === 'Verified') {
      setIsAutoPolling(false);
      return;
    }

    let attempts = 0;
    const interval = setInterval(async () => {
      attempts++;
      if (attempts > 12) {
        setIsAutoPolling(false);
        clearInterval(interval);
        return;
      }
      try {
        const res = await fetch('/api/payments/verify-tid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            invoiceId: paymentInvoice.id,
            transactionId: paymentTransactionId.trim(),
            channel: paymentChannel,
            proofImageUrl: paymentProofUrl || undefined,
            payerName: formData.fullName,
            payerEmail: formData.email,
            payerPhone: formData.phone,
            payerCity: formData.city
          })
        });
        const data = await res.json();
        if (res.ok && data?.payment) {
          setPaymentInvoice(data.payment);
          if (data.verified || data.payment.status === 'Verified') {
            setIsAutoPolling(false);
            clearInterval(interval);
            addToast(`Payment Verified! Official Receipt ${data.payment.receiptNumber || ''} issued.`, 'success');
          }
        }
      } catch {}
    }, 5000);

    return () => clearInterval(interval);
  }, [isAutoPolling, paymentInvoice?.id, paymentInvoice?.status]);

  useDocumentSEO({
    title: 'Apply for Official Membership | NexGen Council',
    description:
      'Submit your official membership application for the NexGen Women Empowerment & Youth Leadership Council. Choose your membership tier and council committee.',
    canonicalPath: '/membership',
    ogType: 'website',
    ogImage: '/banner.png',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: window.location.origin },
          { '@type': 'ListItem', position: 2, name: 'Membership Application', item: `${window.location.origin}/membership` }
        ]
      }
    ]
  });

  const hasUnsavedProgress = useMemo(() => {
    return (
      formData.fullName.trim().length > 0 ||
      formData.email.trim().length > 0 ||
      formData.phone.trim().length > 0 ||
      formData.city.trim().length > 0 ||
      formData.institutionOrOrg.trim().length > 0 ||
      formData.profession.trim().length > 0 ||
      formData.whyJoin.trim().length > 0 ||
      formData.contributionPlan.trim().length > 0 ||
      formData.competencies.length > 0
    );
  }, [formData]);

  useEffect(() => {
    if (submissionResult) return;
    if (!hasUnsavedProgress && step === 1) {
      try {
        localStorage.removeItem(MEMBERSHIP_DRAFT_STORAGE_KEY);
      } catch {}
      return;
    }
    try {
      localStorage.setItem(
        MEMBERSHIP_DRAFT_STORAGE_KEY,
        JSON.stringify({ step, formData })
      );
    } catch {}
  }, [formData, step, hasUnsavedProgress, submissionResult]);

  const updateField = (field: keyof MembershipFormData, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (submitError) setSubmitError(null);
    if (errors[field]) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const toggleArrayItem = (field: 'competencies' | 'soughtBenefits', item: string) => {
    setFormData(prev => {
      const list = prev[field];
      const exists = list.includes(item);
      const updated = exists ? list.filter(i => i !== item) : [...list, item];
      return { ...prev, [field]: updated };
    });
    if (errors[field]) {
      setErrors(prev => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSelectMembershipTier = (tier: string, recommendedCommittee: string) => {
    setFormData(prev => ({
      ...prev,
      membershipTier: tier,
      preferredCommittee: recommendedCommittee
    }));
    setErrors(prev => {
      const next = { ...prev };
      delete next.membershipTier;
      delete next.preferredCommittee;
      return next;
    });
  };

  const handleResetDraft = () => {
    try {
      localStorage.removeItem(MEMBERSHIP_DRAFT_STORAGE_KEY);
    } catch {}
    setFormData(initialFormData);
    setStep(1);
    setErrors({});
    setSubmitError(null);
    setDraftRestoredNotice(false);
    addToast('Membership draft cleared', 'info');
  };

  const validateStep = (currentStep: number): boolean => {
    const errs: Record<string, string> = {};

    if (currentStep === 1) {
      if (!formData.fullName.trim() || formData.fullName.trim().length < 2) {
        errs.fullName = 'Please enter your full legal name.';
      }
      if (!formData.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
        errs.email = 'Please provide a valid email address.';
      }
      if (!formData.phone.trim() || formData.phone.replace(/[^0-9]/g, '').length < 7) {
        errs.phone = 'Please provide a valid phone or WhatsApp number.';
      }
      if (!formData.city.trim() || formData.city.trim().length < 2) {
        errs.city = 'Please enter your city or district.';
      }
    }

    if (currentStep === 2) {
      if (!formData.institutionOrOrg.trim() || formData.institutionOrOrg.trim().length < 2) {
        errs.institutionOrOrg = 'Please enter your university, organization, or institution.';
      }
      if (!formData.profession.trim() || formData.profession.trim().length < 2) {
        errs.profession = 'Please indicate your current profession, designation, or field of study.';
      }
      if (formData.competencies.length === 0 && !formData.competenciesOther.trim()) {
        errs.competencies = 'Please select or specify at least one core competency.';
      }
    }

    if (currentStep === 3) {
      if (!formData.membershipTier.trim()) {
        errs.membershipTier = 'Please select a membership tier.';
      }
      if (!formData.preferredCommittee.trim()) {
        errs.preferredCommittee = 'Please choose your preferred council wing or committee.';
      }
      if (!formData.whyJoin.trim() || formData.whyJoin.trim().length < 20) {
        errs.whyJoin = 'Please provide at least 20 characters for your statement of purpose.';
      }
      if (!formData.contributionPlan.trim() || formData.contributionPlan.trim().length < 15) {
        errs.contributionPlan = 'Please describe your 12-month contribution plan (at least 15 characters).';
      }
    }

    if (currentStep === 4) {
      if (paymentConfig.membershipFeeEnabled) {
        const hasTid = paymentTransactionId.trim().length >= 5;
        const hasProof = paymentProofUrl.trim().length > 0;
        const isPaid = paymentInvoice?.status === 'Verified';
        if (!hasTid && !hasProof && !isPaid) {
          errs.payment = `Please pay PKR ${paymentConfig.membershipFeePkr.toLocaleString()} via QR or Easypaisa/JazzCash and enter your Transaction ID (TID) or upload a screenshot.`;
        }
      }
      if (!formData.agreedToTerms) {
        errs.agreedToTerms = 'You must agree to the Membership Charter & Code of Conduct.';
      }
      if (!formData.confirmedAccurate) {
        errs.confirmedAccurate = 'Please confirm that all submitted membership details are accurate.';
      }
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    setSubmitError(null);
    if (validateStep(step)) {
      setStep(prev => Math.min(prev + 1, 4));
      window.scrollTo({ top: 180, behavior: 'smooth' });
    }
  };

  const handlePrev = () => {
    setSubmitError(null);
    setStep(prev => Math.max(prev - 1, 1));
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };

  const handleStepClick = (targetStep: number) => {
    if (targetStep === step) return;
    if (targetStep < step) {
      setSubmitError(null);
      setStep(targetStep);
      return;
    }
    if (targetStep === step + 1 && validateStep(step)) {
      setSubmitError(null);
      setStep(targetStep);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validateStep(4)) return;

    if (turnstileStrictRequired && !turnstileToken) {
      const msg = 'Please complete the Cloudflare Turnstile security check before submitting.';
      setSubmitError({ message: msg });
      addToast(msg, 'error');
      return;
    }

    setIsSubmitting(true);

    try {
      const competenciesCombined = [...formData.competencies];
      if (formData.competenciesOther.trim()) {
        competenciesCombined.push(formData.competenciesOther.trim());
      }

      const payload = {
        fullName: formData.fullName,
        email: formData.email,
        phone: formData.phone,
        cnicOrId: formData.cnicOrId,
        dateOfBirth: formData.dateOfBirth,
        gender: formData.gender,
        country: formData.country,
        city: formData.city,
        address: formData.address,
        linkedinUrl: formData.linkedinUrl,
        educationLevel: formData.educationLevel,
        institutionOrOrg: formData.institutionOrOrg,
        profession: formData.profession,
        experienceLevel: formData.experienceLevel,
        competencies: competenciesCombined,
        leadershipTrackRecord: formData.leadershipTrackRecord,
        membershipTier: formData.membershipTier,
        preferredCommittee: formData.preferredCommittee,
        whyJoin: formData.whyJoin,
        contributionPlan: formData.contributionPlan,
        soughtBenefits: formData.soughtBenefits,
        engagementMode: formData.engagementMode,
        monthlyCommitment: formData.monthlyCommitment,
        referralSource: formData.referralSource,
        referredBy: formData.referredBy,
        emergencyContactName: formData.emergencyContactName,
        emergencyContactPhone: formData.emergencyContactPhone,
        additionalMessage: formData.additionalMessage,
        agreedToTerms: formData.agreedToTerms,
        confirmedAccurate: formData.confirmedAccurate,
        paymentId: paymentInvoice?.id || undefined,
        paymentTransactionId: paymentTransactionId.trim() || undefined,
        paymentChannel,
        paymentProofUrl: paymentProofUrl || undefined,
        paymentNote: paymentNote.trim() || undefined,
        cfTurnstileToken: turnstileToken || undefined
      };

      const res = await fetch('/api/memberships/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok) {
        const errMessage = data.error || 'Failed to submit membership application.';
        setSubmitError({
          message: errMessage,
          isDuplicate: res.status === 409 || Boolean(data.duplicate),
          referenceCode: typeof data.referenceCode === 'string' ? data.referenceCode : undefined
        });
        addToast(errMessage, 'error');
        return;
      }

      try {
        localStorage.removeItem(MEMBERSHIP_DRAFT_STORAGE_KEY);
      } catch {}

      setIsAutoPolling(false);
      setSubmissionResult({
        referenceCode: data.referenceCode,
        applicationId: data.applicationId,
        applicantName: formData.fullName,
        membershipTier: formData.membershipTier,
        preferredCommittee: formData.preferredCommittee,
        applicantCity: formData.city,
        payment: data.payment || paymentInvoice
      });
      addToast('Official membership application submitted successfully!', 'success');
      window.scrollTo({ top: 120, behavior: 'smooth' });
    } catch (err: any) {
      const msg = err.message || 'Submission error. Please check your network.';
      setSubmitError({ message: msg });
      addToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
      setTurnstileToken('');
      setTurnstileResetSignal((n) => n + 1);
    }
  };

  const handleCopyPaymentField = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value);
    setCopiedAccountKey(key);
    addToast(`${label} copied!`, 'info');
    setTimeout(() => setCopiedAccountKey(null), 2000);
  };

  const handleShareQrToApps = async () => {
    try {
      navigator.clipboard.writeText(paymentConfig.merchantTillNumber).catch(() => {});
    } catch {}

    if (brandedQrFile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const canShareFile = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [brandedQrFile] }) : true;
        if (canShareFile) {
          await navigator.share({
            title: `Pay PKR ${paymentConfig.membershipFeePkr.toLocaleString()} — NexGen Council`,
            text: `Merchant Till ID: ${paymentConfig.merchantTillNumber} | Amount: PKR ${paymentConfig.membershipFeePkr}`,
            files: [brandedQrFile]
          });
          addToast('QR shared! Select your wallet/bank app or Save to Gallery.', 'success');
          return;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    setShowAppChooser(true);
  };

  const handleLaunchWalletApp = (app: MobileWalletAppOption) => {
    try {
      navigator.clipboard.writeText(paymentConfig.merchantTillNumber);
      setCopiedAccountKey('till');
      setTimeout(() => setCopiedAccountKey(null), 2500);
    } catch {}

    setSelectedAppNotice(
      `Merchant Till ID ${paymentConfig.merchantTillNumber} copied! Inside ${app.name}, choose "Scan QR → From Gallery" (select saved QR) OR "Till Payment / Raast" and send PKR ${paymentConfig.membershipFeePkr.toLocaleString()}.`
    );

    if (isAndroidDevice() && app.androidPackage) {
      window.location.href = buildAndroidPackageIntentUrl(app.androidPackage);
      return;
    }

    addToast(`Till ID ${paymentConfig.merchantTillNumber} copied! Open ${app.name} on your phone to scan or enter Till ID.`, 'info');
  };

  const handleProofFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      addToast('Please upload a PNG, JPG, or WEBP screenshot.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      addToast('Screenshot image must be under 5MB.', 'error');
      return;
    }
    setUploadingProof(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/payments/proof-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, invoiceId: paymentInvoice?.id })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setPaymentProofUrl(data.proofUrl);
      if (errors.payment) {
        setErrors(prev => {
          const next = { ...prev };
          delete next.payment;
          return next;
        });
      }
      addToast('Payment screenshot attached successfully!', 'success');
    } catch (err: any) {
      addToast(err.message || 'Failed to upload screenshot.', 'error');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleVerifyTidClick = async () => {
    const cleanTid = paymentTransactionId.trim();
    if (cleanTid.length < 5) {
      addToast('Please enter your Transaction ID (TID) — at least 5 characters.', 'error');
      return;
    }
    setVerifyingTid(true);
    try {
      const res = await fetch('/api/payments/verify-tid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: paymentInvoice?.id,
          transactionId: cleanTid,
          channel: paymentChannel,
          proofImageUrl: paymentProofUrl || undefined,
          payerNote: paymentNote.trim() || undefined,
          payerName: formData.fullName,
          payerEmail: formData.email,
          payerPhone: formData.phone,
          payerCity: formData.city,
          purpose: `Official Membership Fee — ${formData.membershipTier}`
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to verify Transaction ID.');

      if (data.payment) setPaymentInvoice(data.payment);
      if (errors.payment) {
        setErrors(prev => {
          const next = { ...prev };
          delete next.payment;
          return next;
        });
      }
      if (data.verified) {
        setIsAutoPolling(false);
        addToast(data.message || 'Payment Verified & Official Receipt Issued!', 'success');
      } else {
        setIsAutoPolling(true);
        addToast('TID recorded! Checking incoming email alerts automatically (or submit application now).', 'info');
      }
    } catch (err: any) {
      addToast(err.message || 'Verification error.', 'error');
    } finally {
      setVerifyingTid(false);
    }
  };

  const copyReferenceCode = () => {
    if (!submissionResult) return;
    navigator.clipboard.writeText(submissionResult.referenceCode);
    setCopiedCode(true);
    addToast('Membership reference code copied!', 'info');
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const whyJoinLen = formData.whyJoin.trim().length;
  const whyJoinPct = Math.min(100, Math.round((whyJoinLen / 20) * 100));
  const planLen = formData.contributionPlan.trim().length;
  const planPct = Math.min(100, Math.round((planLen / 15) * 100));

  // SUCCESS CONFIRMATION VIEW
  if (submissionResult) {
    const configuredGroupLink =
      formData.gender === 'Male' && (settings?.membershipWhatsappGroupLinkMale || settings?.volunteerWhatsappGroupLinkMale)
        ? (settings?.membershipWhatsappGroupLinkMale || settings?.volunteerWhatsappGroupLinkMale)
        : formData.gender === 'Female' && (settings?.membershipWhatsappGroupLinkFemale || settings?.volunteerWhatsappGroupLinkFemale)
        ? (settings?.membershipWhatsappGroupLinkFemale || settings?.volunteerWhatsappGroupLinkFemale)
        : (settings?.membershipWhatsappGroupLink || settings?.volunteerWhatsappGroupLink);

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 print:max-w-none print:px-0 print:py-0">
        <ApplicationReceiptDocument
          receiptTypeLabel="Official Membership Receipt"
          heading="Council Membership Application Receipt"
          referenceCode={submissionResult.referenceCode}
          applicantName={submissionResult.applicantName}
          statusLabel="Pending Committee Review"
          submittedAt={new Date().toISOString()}
          organizationName={settings?.organizationName}
          contactEmail={settings?.contactEmail}
          contactPhone={settings?.contactPhone}
          officeAddress={settings?.officeAddress}
          fields={[
            { label: 'Applicant Full Name', value: submissionResult.applicantName },
            { label: 'Requested Membership Tier', value: submissionResult.membershipTier },
            { label: 'Preferred Council Wing', value: submissionResult.preferredCommittee },
            { label: 'City / Chapter', value: submissionResult.applicantCity || 'National' },
            { label: 'Email Address', value: formData.email || 'Provided on file' },
            { label: 'WhatsApp / Phone', value: formData.phone || 'Provided on file' }
          ]}
          nextStepsNote="Keep this official receipt and Reference Code safe for your records. The Membership Committee reviews all dossiers and publishes status updates live at nexgencouncil.bond/track. Once approved, you can claim your QR-verified Member ID Card and official letters."
        />
        <div className="bg-white rounded-3xl p-8 sm:p-12 border border-slate-200 shadow-lg space-y-8 print:hidden">
          <div className="text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
              Membership Dossier Registered
            </p>
            <h2 className="text-3xl font-serif font-bold text-slate-900">
              Application Received by Council Secretariat
            </h2>
            <p className="text-slate-600 max-w-lg mx-auto text-sm sm:text-base">
              Thank you, <strong className="text-slate-900">{submissionResult.applicantName}</strong>. Your application for{' '}
              <strong className="text-indigo-950">{submissionResult.membershipTier}</strong> membership has been queued for Membership Committee review.
            </p>
          </div>

          <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                  Official Membership Reference Code
                </p>
                <p className="font-mono text-2xl sm:text-3xl font-bold tracking-wider text-white mt-1 tabular-nums">
                  {submissionResult.referenceCode}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyReferenceCode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 print:hidden"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Receipt</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/15 text-xs">
              <div>
                <span className="text-slate-400 block">Requested Tier</span>
                <strong className="text-amber-300">{submissionResult.membershipTier}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Council Wing</span>
                <strong className="text-white">{submissionResult.preferredCommittee}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Chapter &amp; Status</span>
                <strong className="text-white">{submissionResult.applicantCity || 'National'} · Pending</strong>
              </div>
            </div>
          </div>

          {submissionResult.payment && (
            <div
              className={`rounded-2xl p-5 border space-y-4 ${
                submissionResult.payment.status === 'Verified'
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-amber-50 border-amber-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      submissionResult.payment.status === 'Verified'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      Membership Fee Invoice &amp; Receipt
                    </span>
                    <h4 className="font-serif font-bold text-base text-slate-900">
                      {submissionResult.payment.status === 'Verified'
                        ? `Paid & Verified — ${submissionResult.payment.receiptNumber || submissionResult.payment.invoiceNumber}`
                        : `Invoice ${submissionResult.payment.invoiceNumber} — ${submissionResult.payment.status}`}
                    </h4>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setReceiptModalData({
                      invoiceNumber: submissionResult.payment!.invoiceNumber,
                      receiptNumber: submissionResult.payment!.receiptNumber,
                      referenceCode: submissionResult.referenceCode,
                      payerName: submissionResult.applicantName,
                      payerEmail: formData.email,
                      payerPhone: formData.phone,
                      payerCity: submissionResult.applicantCity,
                      purpose: `Official Membership Fee — ${submissionResult.membershipTier}`,
                      amountPkr: submissionResult.payment!.amountPkr,
                      channel: submissionResult.payment!.channel,
                      transactionId: submissionResult.payment!.transactionId,
                      status: submissionResult.payment!.status,
                      verificationMethod: submissionResult.payment!.verificationMethod,
                      verifiedAt: submissionResult.payment!.verifiedAt,
                      createdAt: submissionResult.payment!.createdAt,
                      merchantTillNumber: paymentConfig.merchantTillNumber
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    {submissionResult.payment.status === 'Verified' ? 'View / Print Paid Receipt' : 'View / Print Invoice'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-black/10">
                <div>
                  <span className="text-slate-500 block">Amount</span>
                  <strong className="text-slate-900">PKR {submissionResult.payment.amountPkr.toLocaleString()}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Channel</span>
                  <strong className="text-slate-900">{submissionResult.payment.channel}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Transaction ID</span>
                  <strong className="font-mono text-slate-900">{submissionResult.payment.transactionId || 'Attached Proof'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Verification</span>
                  <strong className={submissionResult.payment.status === 'Verified' ? 'text-emerald-800' : 'text-amber-900'}>
                    {submissionResult.payment.status}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {receiptModalData && (
            <PaymentReceiptModal receipt={receiptModalData} onClose={() => setReceiptModalData(null)} />
          )}

          <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 space-y-4">
            <h4 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-900" />
              <span>Membership Vetting &amp; Induction Roadmap</span>
            </h4>
            <div className="space-y-3 text-xs sm:text-sm text-slate-600">
              <div className="flex items-start gap-3">
                <span className="w-5 h-5 rounded-md bg-indigo-950 text-white flex items-center justify-center text-xs shrink-0 font-bold tabular-nums">
                  1
                </span>
                <p>
                  <strong className="text-slate-900">Committee Vetting:</strong> The Membership &amp; Credentials Committee evaluates your tier fit and wing alignment within 3–5 working days.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-5 h-5 rounded-md bg-indigo-950 text-white flex items-center justify-center text-xs shrink-0 font-bold tabular-nums">
                  2
                </span>
                <p>
                  <strong className="text-slate-900">Official Induction Email:</strong> Approved applicants receive a formal Welcome Letter and Member Number (<code className="font-mono text-xs">NXG-M-...</code>) via email.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-5 h-5 rounded-md bg-indigo-950 text-white flex items-center justify-center text-xs shrink-0 font-bold tabular-nums">
                  3
                </span>
                <p>
                  <strong className="text-slate-900">Digital Member ID &amp; Appointment Letter:</strong> Once approved, visit Track Application to claim your QR-Verified Member ID Card and verify official letters.
                </p>
              </div>
            </div>
          </div>

          {configuredGroupLink && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 text-xs">
              <div className="flex items-center gap-2.5 text-emerald-950">
                <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Connect with NexGen Council announcements in our official WhatsApp community channel.</span>
              </div>
              <a
                href={configuredGroupLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold whitespace-nowrap shrink-0"
              >
                Open WhatsApp Group
              </a>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 print:hidden">
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.setItem('nexgen_track_prefill_code', submissionResult.referenceCode);
                } catch {}
                setActivePage('track');
              }}
              className="w-full sm:w-auto px-6 py-3 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm cursor-pointer whitespace-nowrap"
            >
              Track Membership Status
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmissionResult(null);
                setFormData(initialFormData);
                setStep(1);
                setActivePage('home');
              }}
              className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Return to Homepage
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {/* Institutional Editorial Header */}
      <div className="border-b border-slate-200 pb-8 mb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2.5 max-w-3xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-800">
            NexGen Council · Official Membership Portal
          </p>
          <h1 className="text-3xl sm:text-4xl font-serif font-bold text-slate-900 tracking-tight leading-tight">
            Council Membership Application
          </h1>
          <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
            Become an officially inducted member of the NexGen Women Empowerment &amp; Youth Leadership Council. Select your membership tier, align with a council wing, and receive verified credentials.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {hasUnsavedProgress && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{draftRestoredNotice ? 'Draft restored' : 'Draft saved locally'}</span>
            </span>
          )}
          {hasUnsavedProgress && (
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Draft</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActivePage('track')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-950 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span>Track Application</span>
          </button>
        </div>
      </div>

      {/* Horizontal Member Charter & Privileges Strip */}
      <div className="bg-slate-50 rounded-2xl border border-slate-200 mb-8 overflow-hidden">
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
          <div className="px-5 py-3.5 flex flex-col gap-0.5">
            <dt className="text-slate-500 font-medium flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Membership Fee</span>
            </dt>
            <dd className="font-semibold text-indigo-950">
              {paymentConfig.membershipFeeEnabled
                ? `PKR ${paymentConfig.membershipFeePkr.toLocaleString()} (QR / Instant Verify)`
                : 'Merit-Based'}
            </dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col gap-0.5">
            <dt className="text-slate-500 font-medium">Membership Tenure</dt>
            <dd className="font-semibold text-slate-900">12 Months (Renewable)</dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col gap-0.5">
            <dt className="text-slate-500 font-medium">Official Credentials</dt>
            <dd className="font-semibold text-slate-900">QR Member ID &amp; Letter</dd>
          </div>
          <div className="px-5 py-3.5 flex flex-col gap-0.5">
            <dt className="text-slate-500 font-medium">Committee Review</dt>
            <dd className="font-semibold text-slate-900 tabular-nums">3–5 Working Days</dd>
          </div>
        </dl>
      </div>

      {/* Centered 4-Step Application Form */}
      <div className="space-y-6">
          {/* Interactive Stepper */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              {STEP_ITEMS.map(s => {
                const isCompleted = step > s.num;
                const isCurrent = step === s.num;
                const canClick = s.num <= step || s.num === step + 1;
                const Icon = s.icon;

                return (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => canClick && handleStepClick(s.num)}
                    disabled={!canClick}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                      isCurrent
                        ? 'bg-indigo-950 text-white border-indigo-950 shadow-xs'
                        : isCompleted
                        ? 'bg-emerald-50/70 text-emerald-950 border-emerald-200 hover:bg-emerald-100/60 cursor-pointer'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    } ${canClick && !isCurrent ? 'cursor-pointer' : !canClick ? 'cursor-default opacity-75' : ''}`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold tabular-nums ${
                        isCurrent
                          ? 'bg-white/15 text-white'
                          : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-slate-500 border border-slate-200'
                      }`}
                    >
                      {isCompleted ? <Check className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                    </div>
                    <div className="min-w-0 hidden sm:block">
                      <div className="text-[11px] font-bold leading-tight truncate">
                        {s.num}. {s.title}
                      </div>
                      <div
                        className={`text-[10px] leading-tight truncate mt-0.5 ${
                          isCurrent ? 'text-indigo-200' : isCompleted ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {s.subtitle}
                      </div>
                    </div>
                    <span className="sm:hidden text-[11px] font-bold tabular-nums">
                      Step {s.num}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-7">
              {/* STEP 1: IDENTITY & CHAPTER PROFILE */}
              {step === 1 && (
                <div className="space-y-6">
                  <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-serif font-bold text-slate-900">
                        1. Identity &amp; Chapter Profile
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Used to issue your official Membership Number, Member ID Card, and Secretariat communications.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                      1 / 4
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Full Legal Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.fullName}
                        onChange={e => updateField('fullName', e.target.value)}
                        placeholder="e.g. Ayesha Siddiqui"
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                          errors.fullName
                            ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                            : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                        }`}
                      />
                      {errors.fullName && <p className="text-rose-600 text-xs mt-1">{errors.fullName}</p>}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Email Address <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="email"
                        value={formData.email}
                        onChange={e => updateField('email', e.target.value)}
                        placeholder="e.g. ayesha@example.com"
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                          errors.email
                            ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                            : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                        }`}
                      />
                      {errors.email && <p className="text-rose-600 text-xs mt-1">{errors.email}</p>}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Phone / WhatsApp Number <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="tel"
                        value={formData.phone}
                        onChange={e => updateField('phone', e.target.value)}
                        placeholder="e.g. +92 300 0000000"
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                          errors.phone
                            ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                            : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                        }`}
                      />
                      {errors.phone && <p className="text-rose-600 text-xs mt-1">{errors.phone}</p>}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        CNIC / National ID or Student ID (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.cnicOrId}
                        onChange={e => updateField('cnicOrId', e.target.value)}
                        placeholder="e.g. 34603-XXXXXXX-X or University ID"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Date of Birth
                      </label>
                      <BrandedDatePicker
                        ariaLabel="Date of Birth"
                        placeholder="Select date of birth"
                        value={formData.dateOfBirth}
                        max={new Date().toISOString().split('T')[0]}
                        yearRange={[1950, new Date().getFullYear()]}
                        onChange={val => updateField('dateOfBirth', val)}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Gender Identity
                      </label>
                      <select
                        value={formData.gender}
                        onChange={e => updateField('gender', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700 bg-white"
                      >
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                        <option value="Non-binary">Non-binary</option>
                        <option value="Prefer not to say">Prefer not to say</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Country / Region
                      </label>
                      <input
                        type="text"
                        value={formData.country}
                        onChange={e => updateField('country', e.target.value)}
                        placeholder="e.g. Pakistan, United Kingdom, UAE"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        City / District Chapter <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        list="nexgen-membership-cities"
                        value={formData.city}
                        onChange={e => updateField('city', e.target.value)}
                        placeholder="e.g. Sialkot, Lahore, Karachi"
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                          errors.city
                            ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                            : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                        }`}
                      />
                      <datalist id="nexgen-membership-cities">
                        {QUICK_CITIES.map(c => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                      {errors.city && <p className="text-rose-600 text-xs mt-1">{errors.city}</p>}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {QUICK_CITIES.slice(0, 5).map(cityName => (
                          <button
                            key={cityName}
                            type="button"
                            onClick={() => updateField('city', cityName)}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                              formData.city.trim().toLowerCase() === cityName.toLowerCase()
                                ? 'bg-indigo-950 text-white border-indigo-950'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {cityName}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        LinkedIn or Portfolio URL (Optional)
                      </label>
                      <input
                        type="url"
                        value={formData.linkedinUrl}
                        onChange={e => updateField('linkedinUrl', e.target.value)}
                        placeholder="https://linkedin.com/in/..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Residential / Mailing Address (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.address}
                        onChange={e => updateField('address', e.target.value)}
                        placeholder="Street address, neighborhood, or campus hostel"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: ACADEMIC, PROFESSIONAL & LEADERSHIP PROFILE */}
              {step === 2 && (
                <div className="space-y-6">
                  <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-serif font-bold text-slate-900">
                        2. Academic, Organization &amp; Leadership Credentials
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Tell us about your institutional affiliation, professional background, and core leadership strengths.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                      2 / 4
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Academic Standing / Education Level
                      </label>
                      <select
                        value={formData.educationLevel}
                        onChange={e => updateField('educationLevel', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700 bg-white"
                      >
                        <option value="High School / Intermediate">High School / Intermediate</option>
                        <option value="Undergraduate Student">Undergraduate Student</option>
                        <option value="Bachelor's Degree">Bachelor&apos;s Degree</option>
                        <option value="Master's Degree">Master&apos;s Degree</option>
                        <option value="Doctorate / PhD">Doctorate / PhD</option>
                        <option value="Professional / Industry Leader">Professional / Industry Leader</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Leadership / Professional Experience
                      </label>
                      <select
                        value={formData.experienceLevel}
                        onChange={e => updateField('experienceLevel', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700 bg-white"
                      >
                        <option value="Emerging (0 - 1 Year)">Emerging (0 - 1 Year)</option>
                        <option value="1 - 3 Years">Associate (1 - 3 Years)</option>
                        <option value="3 - 5 Years">Mid-Level (3 - 5 Years)</option>
                        <option value="5+ Years">Senior / Executive (5+ Years)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        University, Organization, or Employer <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={formData.institutionOrOrg}
                          onChange={e => updateField('institutionOrOrg', e.target.value)}
                          placeholder="e.g. University of Sialkot, Beaconhouse, Tech Studio"
                          className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                            errors.institutionOrOrg
                              ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                              : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                          }`}
                        />
                      </div>
                      {errors.institutionOrOrg && (
                        <p className="text-rose-600 text-xs mt-1">{errors.institutionOrOrg}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Current Profession / Designation / Major <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.profession}
                        onChange={e => updateField('profession', e.target.value)}
                        placeholder="e.g. BS CS Student, Policy Analyst, Entrepreneur"
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                          errors.profession
                            ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                            : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                        }`}
                      />
                      {errors.profession && <p className="text-rose-600 text-xs mt-1">{errors.profession}</p>}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Core Competencies &amp; Domain Strengths <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {formData.competencies.length} selected
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {COMPETENCY_OPTIONS.map(comp => {
                        const isSelected = formData.competencies.includes(comp);
                        return (
                          <button
                            type="button"
                            key={comp}
                            onClick={() => toggleArrayItem('competencies', comp)}
                            className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs sm:text-sm font-medium transition-all text-left cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-50 border-indigo-700 text-indigo-950 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                isSelected ? 'bg-indigo-900 border-indigo-900 text-white' : 'border-slate-300'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </div>
                            <span>{comp}</span>
                          </button>
                        );
                      })}
                    </div>
                    {errors.competencies && <p className="text-rose-600 text-xs mt-2">{errors.competencies}</p>}

                    <div className="mt-3">
                      <input
                        type="text"
                        value={formData.competenciesOther}
                        onChange={e => updateField('competenciesOther', e.target.value)}
                        placeholder="Other domain expertise (e.g. Legal Aid, Graphic Design, Urdu/English Editorial)"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Leadership Track Record &amp; Notable Initiatives (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={formData.leadershipTrackRecord}
                      onChange={e => updateField('leadershipTrackRecord', e.target.value)}
                      placeholder="Highlight student societies, civic projects, startups, fellowships, or community initiatives you have led or supported..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                    />
                  </div>
                </div>
              )}

              {/* STEP 3: MEMBERSHIP TIER, VISION & COUNCIL ENGAGEMENT */}
              {step === 3 && (
                <div className="space-y-6">
                  <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-serif font-bold text-slate-900">
                        3. Membership Tier, Wing &amp; Vision Questions
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Help the Membership Committee understand your motivation, 12-month goals, and preferred council wing.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                      3 / 4
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Which Membership Category / Tier are you applying for? <span className="text-rose-500">*</span>
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Selecting a tier suggests a matching wing below
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {MEMBERSHIP_TIERS.map(item => {
                        const isSelected =
                          formData.membershipTier.trim().toLowerCase() === item.tier.toLowerCase();
                        return (
                          <button
                            key={item.tier}
                            type="button"
                            onClick={() => handleSelectMembershipTier(item.tier, item.recommendedCommittee)}
                            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-50/90 border-indigo-700 text-slate-900'
                                : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">{item.tier}</span>
                              {isSelected && <CheckCircle2 className="w-4 h-4 text-indigo-800 shrink-0" />}
                            </div>
                            <p className="text-[11px] font-medium text-amber-800 mt-0.5">{item.badge}</p>
                            <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{item.summary}</p>
                          </button>
                        );
                      })}
                    </div>
                    {errors.membershipTier && (
                      <p className="text-rose-600 text-xs mt-1.5">{errors.membershipTier}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Preferred Council Wing / Committee <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={formData.preferredCommittee}
                      onChange={e => updateField('preferredCommittee', e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 bg-white ${
                        errors.preferredCommittee
                          ? 'border-rose-400 focus:ring-rose-200'
                          : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                      }`}
                    >
                      {COUNCIL_COMMITTEES.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    {errors.preferredCommittee && (
                      <p className="text-rose-600 text-xs mt-1">{errors.preferredCommittee}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Statement of Purpose: Why do you want to become an Official Member of NexGen Council?{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          whyJoinLen >= 20 ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {whyJoinLen} / 20 min chars
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={formData.whyJoin}
                      onChange={e => updateField('whyJoin', e.target.value)}
                      placeholder="Share your alignment with women empowerment and youth leadership, and what draws you to NexGen Council membership..."
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                        errors.whyJoin
                          ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                          : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                      }`}
                    />
                    <div className="mt-1.5 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          whyJoinLen >= 20 ? 'bg-emerald-600' : 'bg-indigo-700'
                        }`}
                        style={{ width: `${whyJoinPct}%` }}
                      />
                    </div>
                    {errors.whyJoin && <p className="text-rose-600 text-xs mt-1.5">{errors.whyJoin}</p>}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        12-Month Contribution Plan: How will you contribute to your wing or regional chapter?{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          planLen >= 15 ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {planLen} / 15 min chars
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={formData.contributionPlan}
                      onChange={e => updateField('contributionPlan', e.target.value)}
                      placeholder="e.g. Host a campus awareness seminar, mentor 5 first-year female students, or contribute policy briefs..."
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 transition-all ${
                        errors.contributionPlan
                          ? 'border-rose-400 focus:ring-rose-200 bg-rose-50/30'
                          : 'border-slate-300 focus:ring-indigo-200 focus:border-indigo-700'
                      }`}
                    />
                    <div className="mt-1.5 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          planLen >= 15 ? 'bg-emerald-600' : 'bg-amber-600'
                        }`}
                        style={{ width: `${planPct}%` }}
                      />
                    </div>
                    {errors.contributionPlan && (
                      <p className="text-rose-600 text-xs mt-1.5">{errors.contributionPlan}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Council Programs &amp; Member Benefits You Wish to Engage With
                      </label>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {formData.soughtBenefits.length} selected
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {BENEFIT_OPTIONS.map(benefit => {
                        const isSelected = formData.soughtBenefits.includes(benefit);
                        return (
                          <button
                            type="button"
                            key={benefit}
                            onClick={() => toggleArrayItem('soughtBenefits', benefit)}
                            className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs sm:text-sm font-medium transition-all text-left cursor-pointer ${
                              isSelected
                                ? 'bg-amber-50 border-amber-600 text-amber-950 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                isSelected ? 'bg-amber-600 border-amber-600 text-white' : 'border-slate-300'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </div>
                            <span>{benefit}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Preferred Participation Mode
                      </label>
                      <select
                        value={formData.engagementMode}
                        onChange={e => updateField('engagementMode', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 bg-white"
                      >
                        <option value="Hybrid (In-Person & Virtual)">Hybrid (In-Person &amp; Virtual)</option>
                        <option value="In-Person Chapter Events">In-Person Chapter Events</option>
                        <option value="Virtual / Remote Committees">Virtual / Remote Committees</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Monthly Commitment Capacity
                      </label>
                      <select
                        value={formData.monthlyCommitment}
                        onChange={e => updateField('monthlyCommitment', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 bg-white"
                      >
                        <option value="2 - 4 hours/month">2 - 4 hours / month</option>
                        <option value="5 - 10 hours/month">5 - 10 hours / month</option>
                        <option value="10 - 20 hours/month">10 - 20 hours / month</option>
                        <option value="Advisory / Event-Based">Advisory / Event-Based</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        How did you hear about NexGen Membership?
                      </label>
                      <select
                        value={formData.referralSource}
                        onChange={e => updateField('referralSource', e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 bg-white"
                      >
                        <option value="Social Media">Social Media (Instagram / LinkedIn / Facebook)</option>
                        <option value="University / Campus Chapter">University / Campus Chapter</option>
                        <option value="Existing Member Referral">Existing Member Referral</option>
                        <option value="NexGen Event / Workshop">NexGen Event or Workshop</option>
                        <option value="Official Website / Search">Official Website / Google Search</option>
                        <option value="Partner Organization">Partner Organization</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Referred By / Existing Member Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.referredBy}
                        onChange={e => updateField('referredBy', e.target.value)}
                        placeholder="e.g. Name or NXG-M-XXXX code if referred"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: REFERENCE, PLEDGE & DOSSIER REVIEW */}
              {step === 4 && (
                <div className="space-y-6">
                  <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-serif font-bold text-slate-900">
                        4. Reference, Membership Pledge &amp; Dossier Review
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Verify all details and affirm the NexGen Council Membership Charter before submitting.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums shrink-0">
                      4 / 4
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Emergency Contact or Reference Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={formData.emergencyContactName}
                        onChange={e => updateField('emergencyContactName', e.target.value)}
                        placeholder="e.g. Dr. Nadia / Family Guardian"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Reference / Emergency Phone (Optional)
                      </label>
                      <input
                        type="tel"
                        value={formData.emergencyContactPhone}
                        onChange={e => updateField('emergencyContactPhone', e.target.value)}
                        placeholder="e.g. +92 300 1112233"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Additional Proposal or Note for Membership Committee (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={formData.additionalMessage}
                      onChange={e => updateField('additionalMessage', e.target.value)}
                      placeholder="Any partnership ideas, campus chapter proposals, or accessibility preferences..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-700"
                    />
                  </div>

                  {/* Structured Dossier Summary */}
                  <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Membership Dossier Summary
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                          <span className="font-bold text-slate-900">Identity</span>
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                        </div>
                        <p className="text-slate-900 font-semibold">{formData.fullName || '—'}</p>
                        <p className="text-slate-600 truncate">{formData.email || '—'}</p>
                        <p className="text-slate-600">
                          {formData.phone || '—'} · {formData.city || '—'}
                        </p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                          <span className="font-bold text-slate-900">Credentials</span>
                          <button
                            type="button"
                            onClick={() => setStep(2)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                        </div>
                        <p className="text-slate-900 font-semibold truncate">{formData.institutionOrOrg || '—'}</p>
                        <p className="text-slate-600 truncate">{formData.profession || '—'}</p>
                        <p className="text-slate-600">
                          {formData.competencies.length} competencies{formData.competenciesOther.trim() ? ' + custom' : ''}
                        </p>
                      </div>

                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                          <span className="font-bold text-slate-900">Membership</span>
                          <button
                            type="button"
                            onClick={() => setStep(3)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                        </div>
                        <p className="text-indigo-950 font-bold">{formData.membershipTier}</p>
                        <p className="text-slate-600 truncate">{formData.preferredCommittee}</p>
                        <p className="text-slate-600">{formData.monthlyCommitment}</p>
                      </div>
                    </div>
                  </div>

                  {/* OFFICIAL FEE INVOICE, QR PAYMENT & VERIFICATION MODULE */}
                  {paymentConfig.membershipFeeEnabled && (
                    <div className="rounded-3xl border-2 border-indigo-950/15 bg-white shadow-md overflow-hidden">
                      {/* Invoice Header Banner */}
                      <div className="bg-slate-950 text-white px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b-4 border-amber-400">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                            <QrCode className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                                Official Membership Fee Invoice
                              </span>
                              {paymentInvoice?.invoiceNumber && (
                                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/10 text-white">
                                  {paymentInvoice.invoiceNumber}
                                </span>
                              )}
                            </div>
                            <h3 className="font-serif font-bold text-lg text-white">
                              Amount Payable: PKR {paymentConfig.membershipFeePkr.toLocaleString()}
                            </h3>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                              paymentInvoice?.status === 'Verified'
                                ? 'bg-emerald-400 text-slate-950'
                                : paymentInvoice?.status === 'Pending Verification'
                                ? 'bg-amber-300 text-slate-950'
                                : 'bg-white/15 text-white'
                            }`}
                          >
                            {paymentInvoice?.status === 'Verified'
                              ? 'PAID & VERIFIED'
                              : paymentInvoice?.status || 'Awaiting Payment'}
                          </span>
                          {paymentInvoice && (
                            <button
                              type="button"
                              onClick={() =>
                                setReceiptModalData({
                                  invoiceNumber: paymentInvoice.invoiceNumber,
                                  receiptNumber: paymentInvoice.receiptNumber,
                                  payerName: formData.fullName || 'Applicant',
                                  payerEmail: formData.email,
                                  payerPhone: formData.phone,
                                  payerCity: formData.city,
                                  purpose: `Official Membership Fee — ${formData.membershipTier}`,
                                  amountPkr: paymentInvoice.amountPkr,
                                  channel: paymentChannel,
                                  transactionId: paymentTransactionId || paymentInvoice.transactionId,
                                  status: paymentInvoice.status,
                                  verificationMethod: paymentInvoice.verificationMethod,
                                  verifiedAt: paymentInvoice.verifiedAt,
                                  createdAt: paymentInvoice.createdAt,
                                  merchantTillNumber: paymentConfig.merchantTillNumber
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5 text-amber-300" />
                              <span>{paymentInvoice.status === 'Verified' ? 'Paid Receipt' : 'Print Invoice'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                        {/* Left Column: ONLY Official Merchant Till QR (Pre-Filled Amount + App Chooser) */}
                        <div className="lg:col-span-5 bg-slate-50 rounded-2xl border border-slate-200 p-4 flex flex-col items-center text-center space-y-3">
                          <div className="flex items-center justify-between gap-2 w-full text-[11px]">
                            <span className="font-bold text-emerald-800 uppercase tracking-wider">
                              Merchant Till QR
                            </span>
                            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-semibold">
                              <button
                                type="button"
                                onClick={() => setQrViewMode('prefilled')}
                                className={`px-2 py-0.5 rounded cursor-pointer ${
                                  qrViewMode === 'prefilled' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                                }`}
                              >
                                Pre-Filled
                              </button>
                              <button
                                type="button"
                                onClick={() => setQrViewMode('static')}
                                className={`px-2 py-0.5 rounded cursor-pointer ${
                                  qrViewMode === 'static' ? 'bg-indigo-950 text-white' : 'text-slate-600'
                                }`}
                              >
                                Static
                              </button>
                              {paymentConfig.merchantCardImageUrl && (
                                <button
                                  type="button"
                                  onClick={() => setQrViewMode('card')}
                                  className={`px-2 py-0.5 rounded cursor-pointer ${
                                    qrViewMode === 'card' ? 'bg-indigo-950 text-white' : 'text-slate-600'
                                  }`}
                                >
                                  Standee
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="bg-white p-2.5 rounded-2xl border-2 border-emerald-600/20 shadow-xs w-full max-w-[235px] relative">
                            <img
                              src={
                                qrViewMode === 'card' && paymentConfig.merchantCardImageUrl
                                  ? paymentConfig.merchantCardImageUrl
                                  : qrViewMode === 'static'
                                  ? (paymentConfig.qrImageUrl &&
                                    paymentConfig.qrImageUrl !== '/assets/donation-qr-easypaisa.png'
                                      ? paymentConfig.qrImageUrl
                                      : staticQrDataUrl ||
                                        paymentConfig.qrImageUrl ||
                                        '/assets/donation-qr-easypaisa.png')
                                  : prefilledQrDataUrl || paymentConfig.qrImageUrl || '/assets/donation-qr-easypaisa.png'
                              }
                              alt="Easypaisa / Raast Merchant QR Code — NexGen Council"
                              className="w-full h-52 object-contain rounded-xl"
                            />
                            {qrViewMode === 'prefilled' && prefilledQrDataUrl && (
                              <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                                <Sparkles className="w-3 h-3 text-emerald-600" />
                                <span>Amount Auto-Filled: PKR {paymentConfig.membershipFeePkr.toLocaleString()}</span>
                              </span>
                            )}
                          </div>

                          <div className="w-full space-y-1.5 text-xs">
                            <p className="font-bold text-slate-900">{paymentConfig.merchantAccountTitle}</p>
                            <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200">
                              <div className="text-left">
                                <span className="text-[10px] text-slate-500 block">Easypaisa Merchant Till ID</span>
                                <strong className="font-mono text-indigo-950 text-sm tracking-wide">
                                  {paymentConfig.merchantTillNumber}
                                </strong>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopyPaymentField('till', paymentConfig.merchantTillNumber, 'Merchant Till ID')}
                                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedAccountKey === 'till' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                                <span>Copy Till</span>
                              </button>
                            </div>
                          </div>

                          {/* Mobile Single-Phone Payment Actions */}
                          <div className="w-full space-y-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setShowAppChooser(true)}
                              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                            >
                              <Smartphone className="w-4 h-4 text-amber-300" />
                              <span>Pay via Wallet / Banking App</span>
                            </button>

                            <div className="grid grid-cols-2 gap-2">
                              <a
                                href={brandedQrUrl || prefilledQrDataUrl || paymentConfig.qrImageUrl || '/assets/donation-qr-easypaisa.png'}
                                download={`NexGen-Till-${paymentConfig.merchantTillNumber}-PKR${paymentConfig.membershipFeePkr}-QR.png`}
                                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Save QR</span>
                              </a>
                              <button
                                type="button"
                                onClick={handleShareQrToApps}
                                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5 text-indigo-800" />
                                <span>Share QR</span>
                              </button>
                            </div>

                            <p className="text-[10.5px] text-slate-500 leading-relaxed pt-0.5">
                              Works with <strong>Easypaisa, JazzCash, NayaPay, SadaPay &amp; all Raast banking apps</strong>. Using 1 phone? Tap <strong>Pay via Wallet / Banking App</strong> or <strong>Save QR</strong> &rarr; Scan from Gallery.
                            </p>
                          </div>
                        </div>

                        {/* Right Column: Instant Email Verification & Screenshot Proof */}
                        <div className="lg:col-span-7 space-y-4">
                          <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 space-y-1">
                            <p className="font-bold flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                              <span>How to Pay &amp; Verify Instantly</span>
                            </p>
                            <p className="text-[11.5px] text-slate-700 leading-relaxed">
                              1. Scan the Merchant Till QR (amount <strong>PKR {paymentConfig.membershipFeePkr.toLocaleString()}</strong> auto-fills in supported Raast/Wallet apps) or pay Till ID{' '}
                              <strong className="font-mono">{paymentConfig.merchantTillNumber}</strong>.<br />
                              2. Enter your <strong>Transaction ID (TID)</strong> below and click <strong>Verify Transaction ID</strong> to receive your Official Paid Receipt.
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">Payment Channel Used</label>
                              <select
                                value={paymentChannel}
                                onChange={e => setPaymentChannel(e.target.value)}
                                disabled={paymentInvoice?.status === 'Verified'}
                                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-medium"
                              >
                                <option value="Easypaisa Merchant QR">Easypaisa App (Merchant QR Till {paymentConfig.merchantTillNumber})</option>
                                <option value="Raast / Banking App QR">Raast / Mobile Banking App QR</option>
                                <option value="JazzCash / NayaPay / SadaPay QR">JazzCash / NayaPay / SadaPay (QR Scan)</option>
                              </select>
                            </div>

                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">
                                Transaction ID (TID / Ref #) <span className="text-rose-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={paymentTransactionId}
                                disabled={paymentInvoice?.status === 'Verified'}
                                onChange={e => {
                                  setPaymentTransactionId(e.target.value);
                                  if (errors.payment) {
                                    setErrors(prev => {
                                      const next = { ...prev };
                                      delete next.payment;
                                      return next;
                                    });
                                  }
                                }}
                                placeholder="e.g. 45892019482"
                                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono text-xs focus:ring-2 focus:ring-indigo-300"
                              />
                            </div>
                          </div>

                          {/* Verify Action Button + Live Auto-Check Status */}
                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              onClick={handleVerifyTidClick}
                              disabled={verifyingTid || paymentInvoice?.status === 'Verified' || paymentTransactionId.trim().length < 5}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                            >
                              {verifyingTid ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
                              )}
                              <span>
                                {paymentInvoice?.status === 'Verified'
                                  ? 'Verified & Paid'
                                  : verifyingTid
                                  ? 'Checking Email Alerts...'
                                  : 'Verify Transaction ID'}
                              </span>
                            </button>

                            {isAutoPolling && paymentInvoice?.status !== 'Verified' && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                                <RefreshCw className="w-3 h-3 animate-spin" />
                                <span>Listening for incoming Easypaisa alert...</span>
                              </span>
                            )}
                          </div>

                          {paymentInvoice?.status === 'Verified' && (
                            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-start gap-2.5">
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                              <div>
                                <p className="font-bold">
                                  Payment Automatically Verified! Official Receipt: {paymentInvoice.receiptNumber}
                                </p>
                                <p className="text-[11px] text-emerald-800 mt-0.5">
                                  Verified via {paymentInvoice.verificationMethod || 'Email Alert'}. Click &quot;Submit Membership Application&quot; below to complete registration.
                                </p>
                              </div>
                            </div>
                          )}

                          {/* Optional Screenshot Proof Upload */}
                          <div className="pt-2 border-t border-slate-200 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                                <span>Upload Payment Screenshot (Optional Backup Proof)</span>
                              </label>
                              {paymentProofUrl && (
                                <span className="text-[11px] font-bold text-emerald-700">✓ Screenshot attached</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer">
                                <Upload className="w-3.5 h-3.5 text-indigo-800" />
                                <span>{uploadingProof ? 'Uploading...' : paymentProofUrl ? 'Replace Screenshot' : 'Choose Screenshot'}</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/jpg,image/webp"
                                  onChange={handleProofFileChange}
                                  disabled={uploadingProof}
                                  className="hidden"
                                />
                              </label>
                              {paymentProofUrl && (
                                <img
                                  src={paymentProofUrl}
                                  alt="Uploaded payment proof"
                                  className="h-10 w-10 rounded-lg object-cover border border-slate-300"
                                />
                              )}
                            </div>

                            <input
                              type="text"
                              value={paymentNote}
                              onChange={e => setPaymentNote(e.target.value)}
                              placeholder="Sender Account Title or Transfer Note (optional, helps manual verification)"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                            />
                          </div>

                          {errors.payment && (
                            <p className="text-rose-600 text-xs font-semibold flex items-center gap-1.5">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span>{errors.payment}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {receiptModalData && (
                    <PaymentReceiptModal receipt={receiptModalData} onClose={() => setReceiptModalData(null)} />
                  )}

                  {/* Mobile Wallet / Banking App Chooser Modal */}
                  {showAppChooser && (
                    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
                      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 block">
                              Pay PKR {paymentConfig.membershipFeePkr.toLocaleString()} · Till {paymentConfig.merchantTillNumber}
                            </span>
                            <h3 className="font-serif font-bold text-lg text-slate-900">
                              Select Your Banking or Wallet App
                            </h3>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Tap an app to open it on your phone (Till ID is copied automatically), or use the native phone Share Sheet.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowAppChooser(false)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Quick Share Sheet + Gallery Download Bar */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <button
                            type="button"
                            onClick={handleShareQrToApps}
                            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold cursor-pointer"
                          >
                            <Share2 className="w-4 h-4 text-amber-300" />
                            <span>Open Phone Share Sheet</span>
                          </button>
                          <a
                            href={brandedQrUrl || prefilledQrDataUrl || paymentConfig.qrImageUrl || '/assets/donation-qr-easypaisa.png'}
                            download={`NexGen-Till-${paymentConfig.merchantTillNumber}-PKR${paymentConfig.membershipFeePkr}-QR.png`}
                            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                          >
                            <Download className="w-4 h-4" />
                            <span>Save Pre-Filled QR PNG</span>
                          </a>
                        </div>

                        {selectedAppNotice && (
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11.5px] leading-relaxed">
                            {selectedAppNotice}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2.5 text-left">
                          {PAKISTAN_PAYMENT_APPS.map(app => (
                            <button
                              key={app.id}
                              type="button"
                              onClick={() => handleLaunchWalletApp(app)}
                              className="flex items-center justify-between gap-2 p-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-indigo-300 hover:shadow-xs transition-all cursor-pointer group"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border ${app.accentClass}`}
                                >
                                  {app.name.slice(0, 2).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <strong className="text-xs text-slate-900 block truncate">{app.name}</strong>
                                  <span className="text-[10px] text-slate-500 block truncate">{app.subtitle}</span>
                                </div>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-700 shrink-0" />
                            </button>
                          ))}
                        </div>

                        <div className="p-3 rounded-xl bg-slate-100 text-[11px] text-slate-600 leading-relaxed">
                          <strong>Tip for Single-Phone Users:</strong> Tap <strong>Save Pre-Filled QR PNG</strong> first, then open Easypaisa / JazzCash / your Bank app &rarr; tap <strong>QR Pay &rarr; Scan from Gallery</strong>. The <strong>PKR {paymentConfig.membershipFeePkr.toLocaleString()}</strong> amount will auto-fill!
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mandatory Agreements */}
                  <div className="space-y-3.5 pt-1">
                    <label className="flex items-start gap-3 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={formData.agreedToTerms}
                        onChange={e => updateField('agreedToTerms', e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-900 focus:ring-indigo-500 mt-0.5"
                      />
                      <span className="text-xs text-slate-700 leading-relaxed group-hover:text-slate-900">
                        I agree to uphold the <strong>NexGen Council Membership Charter, Code of Conduct, and Ethics Policy</strong>, including zero-tolerance for harassment and commitment to inclusive women empowerment and youth leadership.
                      </span>
                    </label>
                    {errors.agreedToTerms && <p className="text-rose-600 text-xs pl-7">{errors.agreedToTerms}</p>}

                    <label className="flex items-start gap-3 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={formData.confirmedAccurate}
                        onChange={e => updateField('confirmedAccurate', e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-900 focus:ring-indigo-500 mt-0.5"
                      />
                      <span className="text-xs text-slate-700 leading-relaxed group-hover:text-slate-900">
                        I confirm that all details submitted in this membership application are truthful and understand that membership induction is subject to Secretariat approval.
                      </span>
                    </label>
                    {errors.confirmedAccurate && <p className="text-rose-600 text-xs pl-7">{errors.confirmedAccurate}</p>}
                  </div>

                  <div className="pt-2">
                    <TurnstileWidget
                      action="membership_application"
                      onTokenChange={setTurnstileToken}
                      resetSignal={turnstileResetSignal}
                      onStatusChange={(s) => setTurnstileStrictRequired(s.serverConfigured)}
                    />
                  </div>
                </div>
              )}

              {submitError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-rose-950">
                        {submitError.isDuplicate ? 'Duplicate Membership Record Detected' : 'Unable to Submit Application'}
                      </p>
                      <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">{submitError.message}</p>
                    </div>
                  </div>
                  {submitError.isDuplicate && (
                    <button
                      type="button"
                      onClick={() => {
                        if (submitError.referenceCode) {
                          try {
                            sessionStorage.setItem('nexgen_track_prefill_code', submitError.referenceCode);
                          } catch {}
                        }
                        setActivePage('track');
                      }}
                      className="px-4 py-2 rounded-xl bg-rose-900 hover:bg-rose-800 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      Go to Track Application
                    </button>
                  )}
                </div>
              )}

              {/* Stepper Footer Actions */}
              <div className="flex items-center justify-between pt-5 border-t border-slate-100">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                ) : (
                  <div className="text-xs text-slate-400">
                    Fields marked <span className="text-rose-500">*</span> are required
                  </div>
                )}

                {step < 4 ? (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-semibold text-sm transition-colors shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Continue to Step {step + 1}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm transition-colors shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Submitting Application...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Submit Membership Application</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>
  );
};
